// Contas, acessos e tentativas sobre o PostgreSQL real (pnpm test:storage). Somente dados sintéticos.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  attemptKey,
  conclude,
  hashPassword,
  newToken,
  reserve,
  tokenHash,
} from '../src/features/accounts/index.js';
import type { AttemptState, NewAccount, StoredAccount } from '../src/storage/accounts.js';
import { type Migration, migrations } from '../src/storage/migrations/index.js';
import { PostgresStorage } from '../src/storage/postgres-storage.js';
import { StorageUnavailableError } from '../src/storage/storage.js';
import { loadConfig } from '../src/shared/config.js';
import { captureOutput, type Capture } from '../test/capture-output.js';
import { testEnv } from '../test/test-env.js';

const PASSWORD = process.env.TEST_STORAGE_PASSWORD ?? '';
const connection = {
  host: process.env.TEST_STORAGE_HOST,
  port: Number(process.env.TEST_STORAGE_PORT),
  user: 'app_backend',
  password: PASSWORD,
  database: 'app',
};

const NOW = new Date('2026-01-01T12:00:00.000Z');
const later = (ms: number) => new Date(NOW.getTime() + ms);
const HOUR = 3_600_000;
const KEY = attemptKey('sentinela.admin', 'segredo sintético');

const account = (changes: Partial<NewAccount> = {}): NewAccount => ({
  name: 'Sentinela.Pessoa',
  passwordHash: 'scrypt$sintetico$1',
  role: 'common',
  mustChangePassword: true,
  createdAt: NOW,
  ...changes,
});
const administrator = (changes: Partial<NewAccount> = {}) =>
  account({ name: 'sentinela.admin', role: 'administrator', mustChangePassword: false, ...changes });

const token = (label: string) => tokenHash(label);

describe('contas sobre o PostgreSQL real', () => {
  let admin: pg.Client;
  let folder: string;
  let capture: Capture;
  const started: PostgresStorage[] = [];

  beforeAll(async () => {
    expect(PASSWORD, 'execute por pnpm test:storage').not.toBe('');
    admin = new pg.Client(connection);
    admin.on('error', () => {});
    await admin.connect();
  });
  afterAll(() => admin.end());

  beforeEach(async () => {
    await admin.query('DROP TABLE IF EXISTS agent_run, contact_mark, agent, ai_credential, image_file, message, conversation, contact, access, login_attempt, notice, connection, account, schema_migration, sentinel');
    folder = await mkdtemp(join(tmpdir(), 'accounts-'));
    capture = captureOutput();
  });

  afterEach(async () => {
    await Promise.all(started.splice(0).map((storage) => storage.stop()));
    const output = capture.text();
    capture.restore();
    await rm(folder, { recursive: true, force: true });
    expect(output).not.toContain(PASSWORD);
    expect(output.toLowerCase()).not.toContain('sentinela');
  });

  function create(steps?: readonly Migration[]) {
    const env = testEnv({
      DATA_DIR: folder,
      APP_DB_HOST: connection.host,
      APP_DB_PORT: String(connection.port),
      APP_DB_PASSWORD: PASSWORD,
    });
    const storage = new PostgresStorage(loadConfig(env), { migrations: steps });
    started.push(storage);
    storage.start();
    return storage;
  }

  async function prepared(steps?: readonly Migration[]) {
    const storage = create(steps);
    await vi.waitFor(() => expect(storage.isPrepared()).toBe(true), { timeout: 15_000 });
    return storage;
  }

  const store = async () => (await prepared()).accounts;

  type Store = Awaited<ReturnType<typeof store>>;

  async function created(accounts: Store, data: NewAccount): Promise<StoredAccount> {
    expect(await accounts.create(data)).toBe('created');
    return (await accounts.findByName(data.name)) as StoredAccount;
  }

  const opened = (accounts: Store, owner: StoredAccount, label: string) =>
    accounts.openAccess(owner.id, owner.passwordHash, token(label), NOW, later(8 * HOUR));

  const rowCount = async (table: string) =>
    Number((await admin.query(`SELECT count(*) AS total FROM ${table}`)).rows[0].total);

  const tables = async () =>
    (
      await admin.query("SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY 1")
    ).rows.map((row) => row.tablename as string);

  const block = (name: string): AttemptState => ({
    failedAt: [NOW, later(1)],
    pendingAt: [later(2)],
    lockedUntil: name === 'bloqueado' ? later(HOUR) : null,
    expiresAt: later(HOUR),
  });

  const keep = (accounts: Store, key: Buffer, state: AttemptState) =>
    accounts.updateAttempts(key, () => ({ state, result: undefined }));
  const read = (accounts: Store, key: Buffer) =>
    accounts.updateAttempts(key, (state) => ({ state, result: state }));

  describe('preparação', () => {
    it('cria as tabelas e nenhuma conta, acesso ou controle (FR-006)', async () => {
      const accounts = await store();
      expect(await tables()).toEqual([
        'access',
        'account',
        'agent',
        'agent_run',
        'ai_credential',
        'connection',
        'contact',
        'contact_mark',
        'conversation',
        'image_file',
        'login_attempt',
        'message',
        'notice',
        'schema_migration',
      ]);
      for (const table of ['account', 'access', 'login_attempt']) expect(await rowCount(table)).toBe(0);
      expect(await accounts.hasAdministrator()).toBe(false);
      expect(await accounts.findAdministrator()).toBeUndefined();
      expect(await accounts.list()).toEqual([]);
    });

    const noticeRows = async () =>
      (await admin.query('SELECT type, count, last_received_at FROM notice ORDER BY type')).rows;
    const insertNotices = () =>
      admin.query(
        `INSERT INTO notice (type, count, last_received_at)
         VALUES ('messages.upsert', 2, $1), ('connection.update', 1, $1)`,
        [NOW],
      );

    it('a etapa 3 sobre um banco da 002 preserva as contagens de avisos', async () => {
      const previous = await prepared(migrations.slice(0, 2));
      await insertNotices();
      const before = await noticeRows();
      await previous.stop();
      const updated = await prepared();
      expect(await noticeRows()).toEqual(before);
      expect(await updated.accounts.hasAdministrator()).toBe(false);
    });

    it('a etapa 3 que falha não altera nada e conclui na repetição (US3.4)', async () => {
      const previous = await prepared(migrations.slice(0, 2));
      await insertNotices();
      const before = await noticeRows();
      await previous.stop();
      let failing = true;
      const flaky = migrations.map((step) =>
        step.version === 3
          ? {
              ...step,
              up: async (context: Parameters<Migration['up']>[0]) => {
                await step.up(context);
                if (failing) throw new Error('queda no meio');
              },
            }
          : step,
      );
      const storage = create(flaky);
      await vi.waitFor(() => expect(capture.text()).toContain('step 3 failed'), { timeout: 15_000 });
      expect(storage.isPrepared()).toBe(false);
      expect(await tables()).toEqual(['notice', 'schema_migration']);
      expect(await noticeRows()).toEqual(before);
      failing = false;
      await vi.waitFor(() => expect(storage.isPrepared()).toBe(true), { timeout: 15_000 });
      expect(await noticeRows()).toEqual(before);
      expect(await tables()).toContain('account');
    });
  });

  describe('contas', () => {
    it('cria e encontra sem diferenciar maiúsculas, preservando o nome digitado', async () => {
      const accounts = await store();
      const found = await created(accounts, account());
      expect(found).toEqual({ ...account(), id: expect.stringMatching(/^[0-9a-f-]{36}$/), active: true });
      expect(await accounts.findByName('SENTINELA.PESSOA')).toEqual(found);
      expect(await accounts.findByName('outra')).toBeUndefined();
      expect(await accounts.hasAdministrator()).toBe(false);
    });

    it.each(['com\u0000nulo', 'sentinela.pessoa\u0000', 'İ', "' OR true --"])(
      'procurar o nome %j não encontra nem falha',
      async (name) => {
        const accounts = await store();
        await created(accounts, account());
        expect(await accounts.findByName(name)).toBeUndefined();
      },
    );

    it('o administrador é encontrado e único', async () => {
      const accounts = await store();
      const owner = await created(accounts, administrator());
      expect(await accounts.hasAdministrator()).toBe(true);
      expect(await accounts.findAdministrator()).toEqual(owner);
      expect(await accounts.create(administrator({ name: 'outro.admin' }))).toBe('administrator-exists');
      expect(await accounts.create(administrator())).toBe('administrator-exists');
      expect(await accounts.create(account({ name: 'SENTINELA.ADMIN' }))).toBe('name-in-use');
      expect(await rowCount('account')).toBe(1);
    });

    it('lista somente nome, papel, estado e criação, na ordem de criação', async () => {
      const accounts = await store();
      await created(accounts, account({ name: 'zeta', createdAt: later(1) }));
      await created(accounts, administrator({ createdAt: NOW }));
      await created(accounts, account({ name: 'alfa', createdAt: later(2) }));
      expect(await accounts.list()).toStrictEqual([
        { name: 'sentinela.admin', role: 'administrator', active: true, createdAt: NOW },
        { name: 'zeta', role: 'common', active: true, createdAt: later(1) },
        { name: 'alfa', role: 'common', active: true, createdAt: later(2) },
      ]);
    });

    it('criações simultâneas de dois administradores e do mesmo nome: só uma vence', async () => {
      const [first, second] = [await store(), await store()];
      const admins = await Promise.all(
        Array.from({ length: 10 }, (_, index) =>
          (index % 2 ? first : second).create(administrator({ name: `admin.${index}` })),
        ),
      );
      expect(admins.filter((result) => result === 'created')).toHaveLength(1);
      expect(admins.filter((result) => result === 'administrator-exists')).toHaveLength(9);
      const names = await Promise.all(
        Array.from({ length: 10 }, (_, index) =>
          (index % 2 ? first : second).create(account({ name: index % 2 ? 'mesma' : 'MESMA' })),
        ),
      );
      expect(names.filter((result) => result === 'created')).toHaveLength(1);
      expect(names.filter((result) => result === 'name-in-use')).toHaveLength(9);
      expect(await rowCount('account')).toBe(2);
    });

    it('o banco recusa nome fora da regra e administrador desativado ou provisório', async () => {
      const accounts = await store();
      for (const data of [account({ name: 'a b' }), account({ name: 'abc\n' }), administrator({ mustChangePassword: true })]) {
        await expect(accounts.create(data)).rejects.toBeInstanceOf(StorageUnavailableError);
      }
      const owner = await created(accounts, administrator());
      await expect(accounts.setActive(owner.id, false)).rejects.toBeInstanceOf(StorageUnavailableError);
      expect((await accounts.findAdministrator())?.active).toBe(true);
    });
  });

  describe('acessos', () => {
    it('abre, encontra enquanto não expirado e encerra somente o pedido', async () => {
      const accounts = await store();
      const owner = await created(accounts, account());
      expect(await opened(accounts, owner, 'um')).toBe(true);
      expect(await opened(accounts, owner, 'dois')).toBe(true);
      expect(await accounts.findAccess(token('um'), NOW)).toEqual(owner);
      expect(await accounts.findAccess(token('um'), later(8 * HOUR - 1))).toEqual(owner);
      expect(await accounts.findAccess(token('um'), later(8 * HOUR))).toBeUndefined();
      expect(await accounts.findAccess(token('nenhum'), NOW)).toBeUndefined();
      await accounts.endAccess(token('um'));
      await accounts.endAccess(token('um'));
      expect(await accounts.findAccess(token('um'), NOW)).toBeUndefined();
      expect(await accounts.findAccess(token('dois'), NOW)).toEqual(owner);
    });

    it('reativar grava o início da coleta; desativar e reativar sem mudar não o move (FR-011)', async () => {
      const storage = await prepared();
      const owner = await created(storage.accounts, account());
      const access = token('coleta');
      await opened(storage.accounts, owner, 'coleta');
      expect(await storage.connections.beginLink(owner.id, `wa-${'c'.repeat(32)}`, access, NOW)).toBe(true);
      const from = async () =>
        (await admin.query('SELECT collect_from FROM connection')).rows[0]?.collect_from as Date;
      expect(await from()).toEqual(NOW);
      await storage.accounts.setActive(owner.id, true, later(HOUR));
      expect(await from()).toEqual(NOW);
      await storage.accounts.setActive(owner.id, false, later(2 * HOUR));
      expect(await from()).toEqual(NOW);
      await storage.accounts.setActive(owner.id, true, later(3 * HOUR));
      expect(await from()).toEqual(later(3 * HOUR));
    });

    it('desativar apaga os acessos; reativar não os devolve', async () => {
      const accounts = await store();
      const owner = await created(accounts, account());
      const other = await created(accounts, account({ name: 'outra' }));
      await opened(accounts, owner, 'um');
      await opened(accounts, other, 'dois');
      await accounts.setActive(owner.id, false);
      expect(await rowCount('access')).toBe(1);
      expect(await accounts.findAccess(token('um'), NOW)).toBeUndefined();
      expect((await accounts.findByName(owner.name))?.active).toBe(false);
      expect(await opened(accounts, owner, 'tres')).toBe(false);
      await accounts.setActive(owner.id, true);
      expect(await accounts.findAccess(token('um'), NOW)).toBeUndefined();
      expect(await accounts.findAccess(token('dois'), NOW)).toEqual(other);
    });

    it('redefinir a senha grava a marca, apaga acessos e o controle de tentativas', async () => {
      const accounts = await store();
      const owner = await created(accounts, administrator());
      const other = await created(accounts, account({ name: 'outra' }));
      await opened(accounts, owner, 'um');
      await opened(accounts, other, 'dois');
      const otherKey = attemptKey('outra', 'segredo sintético');
      await keep(accounts, KEY, block('bloqueado'));
      await keep(accounts, otherKey, block('bloqueado'));
      expect(await accounts.replacePassword(owner.id, 'scrypt$sintetico$2', false, KEY)).toBe(true);
      expect(await accounts.findAdministrator()).toEqual({ ...owner, passwordHash: 'scrypt$sintetico$2' });
      expect(await accounts.findAccess(token('um'), NOW)).toBeUndefined();
      expect(await accounts.findAccess(token('dois'), NOW)).toEqual(other);
      expect(await read(accounts, KEY)).toBeUndefined();
      expect(await read(accounts, otherKey)).toEqual(block('bloqueado'));
      expect(await opened(accounts, owner, 'tres')).toBe(false);
      expect(await accounts.changePassword(owner.id, owner.passwordHash, 'scrypt$sintetico$3', token('um'), NOW)).toBe(false);
    });

    it('trocar a própria senha mantém o acesso em uso e apaga os demais', async () => {
      const accounts = await store();
      const owner = await created(accounts, account());
      for (const label of ['um', 'dois', 'tres']) await opened(accounts, owner, label);
      expect(await accounts.changePassword(owner.id, 'scrypt$outro', 'scrypt$sintetico$2', token('um'), NOW)).toBe(false);
      expect(await rowCount('access')).toBe(3);
      expect(await accounts.changePassword(owner.id, owner.passwordHash, 'scrypt$sintetico$2', token('dois'), NOW)).toBe(true);
      expect(await accounts.findAccess(token('dois'), NOW)).toEqual({
        ...owner,
        passwordHash: 'scrypt$sintetico$2',
        mustChangePassword: false,
      });
      expect(await rowCount('access')).toBe(1);
    });

    it('abrir acesso e trocar a senha são recusados depois de desativar', async () => {
      const accounts = await store();
      const owner = await created(accounts, account());
      await accounts.setActive(owner.id, false);
      expect(await opened(accounts, owner, 'um')).toBe(false);
      expect(await accounts.changePassword(owner.id, owner.passwordHash, 'scrypt$sintetico$2', token('um'), NOW)).toBe(false);
      expect(await rowCount('access')).toBe(0);
    });

    it.each([
      ['redefinição', "password_hash = 'scrypt$sintetico$9'"],
      ['desativação', 'active = false'],
    ])('uma %s em curso prevalece sobre abrir acesso e trocar a senha', async (_, change) => {
      const accounts = await store();
      const owner = await created(accounts, account());
      const holder = new pg.Client(connection);
      await holder.connect();
      try {
        await holder.query('BEGIN');
        await holder.query(`UPDATE account SET ${change} WHERE id = $1`, [owner.id]);
        await holder.query('DELETE FROM access WHERE account_id = $1', [owner.id]);
        const opening = opened(accounts, owner, 'um');
        const changing = accounts.changePassword(owner.id, owner.passwordHash, 'scrypt$sintetico$2', token('um'), NOW);
        await delay(500);
        await holder.query('COMMIT');
        expect(await Promise.all([opening, changing])).toEqual([false, false]);
        expect(await rowCount('access')).toBe(0);
      } finally {
        await holder.end();
      }
    });
  });

  describe('senha condicionada ao acesso (FR-012, US4.6)', () => {
    const NEXT = 'scrypt$sintetico$2';

    /** Tudo o que uma gravação de senha poderia tocar. */
    const snapshot = async () =>
      Promise.all(
        [
          'SELECT * FROM account ORDER BY name',
          'SELECT * FROM access ORDER BY token_hash',
          'SELECT * FROM login_attempt ORDER BY name_key',
        ].map(async (sql) => (await admin.query(sql)).rows),
      );

    for (const [title, end, at] of [
      ['saída', (a: Store) => a.endAccess(token('um')), NOW],
      ['expiração', async () => {}, later(8 * HOUR)],
      [
        'desativação seguida de reativação',
        async (a: Store, owner: StoredAccount) => {
          await a.setActive(owner.id, false);
          await a.setActive(owner.id, true);
        },
        NOW,
      ],
      [
        'redefinição',
        async (a: Store, owner: StoredAccount) => {
          await a.replacePassword(owner.id, owner.passwordHash, true, KEY);
        },
        NOW,
      ],
    ] as const) {
      it(`trocar a própria senha é recusado depois de ${title}, sem apagar acesso algum`, async () => {
        const accounts = await store();
        const owner = await created(accounts, account());
        await opened(accounts, owner, 'um');
        await end(accounts, owner);
        // Outro acesso da mesma conta, ainda válido no instante da troca.
        await accounts.openAccess(owner.id, owner.passwordHash, token('outro'), NOW, later(9 * HOUR));
        const before = await snapshot();
        expect(await accounts.changePassword(owner.id, owner.passwordHash, NEXT, token('um'), at)).toBe(false);
        expect(await snapshot()).toEqual(before);
      });
    }

    it('o acesso mantido tem de ser da própria conta', async () => {
      const accounts = await store();
      const owner = await created(accounts, account());
      const other = await created(accounts, account({ name: 'outra' }));
      await opened(accounts, owner, 'um');
      await opened(accounts, other, 'dois');
      const before = await snapshot();
      expect(await accounts.changePassword(owner.id, owner.passwordHash, NEXT, token('dois'), NOW)).toBe(false);
      expect(await snapshot()).toEqual(before);
    });

    /** Outra transação encerra o acesso e só confirma depois de a operação estar à espera. */
    async function whileEnding<T>(label: string, operation: () => Promise<T>): Promise<T> {
      const holder = new pg.Client(connection);
      await holder.connect();
      try {
        await holder.query('BEGIN');
        await holder.query('DELETE FROM access WHERE token_hash = $1', [token(label)]);
        let done = false;
        const pending = operation().finally(() => (done = true));
        await delay(500);
        expect(done).toBe(false);
        await holder.query('COMMIT');
        return await pending;
      } finally {
        await holder.end();
      }
    }

    it('uma saída em curso prevalece sobre a troca da própria senha', async () => {
      const accounts = await store();
      const owner = await created(accounts, account());
      await opened(accounts, owner, 'um');
      await opened(accounts, owner, 'dois');
      const changed = await whileEnding('um', () =>
        accounts.changePassword(owner.id, owner.passwordHash, NEXT, token('um'), NOW),
      );
      expect(changed).toBe(false);
      expect((await accounts.findByName(owner.name))?.passwordHash).toBe(owner.passwordHash);
      expect(await accounts.findAccess(token('dois'), NOW)).toBeDefined();
    });

    async function resetting() {
      const accounts = await store();
      const boss = await created(accounts, administrator());
      const target = await created(accounts, account());
      await opened(accounts, boss, 'chefe');
      await opened(accounts, target, 'um');
      await keep(accounts, KEY, block('bloqueado'));
      const reset = (now = NOW) =>
        accounts.replacePassword(target.id, NEXT, true, KEY, { token: token('chefe'), now });
      return { accounts, boss, target, reset };
    }

    it('redefinir com o acesso de quem pede válido grava a senha e encerra os acessos do alvo', async () => {
      const { accounts, target, reset } = await resetting();
      expect(await reset()).toBe(true);
      expect(await accounts.findByName(target.name)).toEqual({ ...target, passwordHash: NEXT });
      expect(await accounts.findAccess(token('um'), NOW)).toBeUndefined();
      expect(await accounts.findAccess(token('chefe'), NOW)).toBeDefined();
      expect(await read(accounts, KEY)).toBeUndefined();
    });

    it.each(['encerrado', 'expirado'])(
      'redefinir com o acesso de quem pede %s não muda senha, acessos nem bloqueio',
      async (case_) => {
        const { accounts, reset } = await resetting();
        if (case_ === 'encerrado') await accounts.endAccess(token('chefe'));
        const before = await snapshot();
        expect(await reset(case_ === 'expirado' ? later(8 * HOUR) : NOW)).toBe(false);
        expect(await snapshot()).toEqual(before);
      },
    );

    it('uma saída em curso de quem pede prevalece sobre a redefinição', async () => {
      const { accounts, target, reset } = await resetting();
      expect(await whileEnding('chefe', () => reset())).toBe(false);
      expect(await accounts.findByName(target.name)).toEqual(target);
      expect(await accounts.findAccess(token('um'), NOW)).toBeDefined();
      expect(await read(accounts, KEY)).toBeDefined();
    });

    it('sem quem pede (comando do administrador), grava mesmo sem acesso algum', async () => {
      const { accounts, boss } = await resetting();
      await accounts.endAccess(token('chefe'));
      expect(await accounts.replacePassword(boss.id, NEXT, false, KEY)).toBe(true);
      expect((await accounts.findAdministrator())?.passwordHash).toBe(NEXT);
    });

    it('nenhum impasse com desativação concorrente', async () => {
      const [first, second] = [await store(), await store()];
      await created(first, administrator());
      const boss = (await first.findAdministrator()) as StoredAccount;
      await opened(first, boss, 'chefe');
      const target = await created(first, account());
      let hash = target.passwordHash;
      for (let round = 0; round < 30; round += 1) {
        await first.setActive(target.id, true);
        await first.openAccess(target.id, hash, token(`volta.${round}`), NOW, later(HOUR));
        const next = `scrypt$sintetico$troca${round}`;
        const results = await Promise.all([
          first.changePassword(target.id, hash, next, token(`volta.${round}`), NOW),
          second.replacePassword(target.id, next, true, KEY, { token: token('chefe'), now: NOW }),
          second.setActive(target.id, false),
        ]);
        expect(results[1]).toBe(true);
        hash = next;
        expect((await first.findByName(target.name))?.active).toBe(false);
        expect(await rowCount('access')).toBe(1);
      }
    });
  });

  describe('controle de tentativas', () => {
    it('grava, relê, substitui e apaga o controle de uma chave', async () => {
      const accounts = await store();
      expect(await read(accounts, KEY)).toBeUndefined();
      expect(await rowCount('login_attempt')).toBe(0);
      await keep(accounts, KEY, block('bloqueado'));
      expect(await read(accounts, KEY)).toEqual(block('bloqueado'));
      await keep(accounts, KEY, block('livre'));
      expect(await read(accounts, KEY)).toEqual(block('livre'));
      const empty = { ...block('livre'), failedAt: [], pendingAt: [] };
      await keep(accounts, KEY, empty);
      expect(await read(accounts, KEY)).toEqual(empty);
      expect(await accounts.updateAttempts(KEY, () => ({ state: undefined, result: 7 }))).toBe(7);
      expect(await rowCount('login_attempt')).toBe(0);
    });

    it('20 atualizações simultâneas da mesma chave não perdem nada', async () => {
      const [first, second] = [await store(), await store()];
      const results = await Promise.all(
        Array.from({ length: 20 }, (_, index) =>
          (index % 2 ? first : second).updateAttempts(KEY, (state) => {
            const pendingAt = [...(state?.pendingAt ?? []), later(index)];
            return {
              state: { failedAt: [], pendingAt, lockedUntil: null, expiresAt: later(HOUR) },
              result: pendingAt.length,
            };
          }),
        ),
      );
      expect(results.sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, index) => index + 1));
      expect((await read(first, KEY))?.pendingAt).toHaveLength(20);
    });

    it('com a regra real, 20 reservas simultâneas liberam exatamente 5', async () => {
      const accounts = await store();
      const results = await Promise.all(
        Array.from({ length: 20 }, () => accounts.updateAttempts(KEY, (state) => reserve(state, NOW))),
      );
      expect(results.filter((result) => result === 'reserved')).toHaveLength(5);
      await accounts.updateAttempts(KEY, (state) => conclude(state, NOW, true, later(1)));
      expect((await read(accounts, KEY))?.pendingAt).toHaveLength(4);
    });
  });

  it('descarta acessos e controles vencidos, e somente eles', async () => {
    const accounts = await store();
    const owner = await created(accounts, account());
    await accounts.openAccess(owner.id, owner.passwordHash, token('curto'), NOW, later(10));
    await opened(accounts, owner, 'longo');
    const longKey = attemptKey('outra', 'segredo sintético');
    await keep(accounts, KEY, { ...block('livre'), expiresAt: later(10) });
    await keep(accounts, longKey, block('livre'));
    await accounts.purgeExpired(later(10));
    expect(await rowCount('access')).toBe(1);
    expect(await rowCount('login_attempt')).toBe(1);
    expect(await accounts.findAccess(token('longo'), NOW)).toEqual(owner);
    expect(await read(accounts, longKey)).toBeDefined();
    expect(await rowCount('account')).toBe(1);
  });

  it('nenhuma senha, nome tentado ou token fica legível nas tabelas (SC-004)', async () => {
    const accounts = await store();
    const password = 'SENTINELA-senha-legivel';
    const typed = 'Sentinela.Inexistente';
    const secret = newToken();
    await created(accounts, administrator({ passwordHash: await hashPassword(password) }));
    const owner = (await accounts.findAdministrator()) as StoredAccount;
    await accounts.openAccess(owner.id, owner.passwordHash, tokenHash(secret), NOW, later(HOUR));
    for (const name of [typed, owner.name]) {
      await accounts.updateAttempts(attemptKey(name, PASSWORD), (state) => reserve(state, NOW));
    }
    const dump = async (table: string) =>
      (await admin.query(`SELECT row_to_json(t)::text AS line FROM ${table} t`)).rows
        .map((row) => row.line as string)
        .join('\n')
        .toLowerCase();
    const readable = (value: string) => [
      value.toLowerCase(),
      Buffer.from(value).toString('hex'),
      Buffer.from(value.toLowerCase()).toString('hex'),
      Buffer.from(value).toString('base64').toLowerCase(),
    ];
    const everything = (
      await Promise.all(['account', 'access', 'login_attempt', 'notice'].map(dump))
    ).join('\n');
    expect(await rowCount('login_attempt')).toBe(2);
    for (const value of [password, typed, secret]) {
      for (const form of readable(value)) expect(everything).not.toContain(form);
    }
    expect(everything).not.toContain(Buffer.from(secret, 'base64url').toString('hex'));
    const attempts = await dump('login_attempt');
    for (const form of readable(owner.name)) expect(attempts).not.toContain(form);
  });

  it('sem preparação, todos os métodos falham como armazenamento indisponível', async () => {
    const storage = create();
    await storage.stop();
    const { accounts } = storage;
    const id = '00000000-0000-0000-0000-000000000000';
    for (const call of [
      () => accounts.hasAdministrator(),
      () => accounts.findAdministrator(),
      () => accounts.findByName('a'),
      () => accounts.list(),
      () => accounts.create(account()),
      () => accounts.setActive(id, false),
      () => accounts.replacePassword(id, 'x', false, KEY),
      () => accounts.changePassword(id, 'x', 'y', KEY, NOW),
      () => accounts.replacePassword(id, 'x', false, KEY, { token: KEY, now: NOW }),
      () => accounts.openAccess(id, 'x', KEY, NOW, NOW),
      () => accounts.findAccess(KEY, NOW),
      () => accounts.endAccess(KEY),
      () => accounts.updateAttempts(KEY, (state) => ({ state, result: 0 })),
      () => accounts.purgeExpired(NOW),
    ]) {
      await expect(call()).rejects.toBeInstanceOf(StorageUnavailableError);
    }
  });
});
