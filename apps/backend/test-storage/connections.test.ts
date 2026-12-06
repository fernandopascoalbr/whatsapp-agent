// Conexões e avisos por conexão sobre o PostgreSQL real (pnpm test:storage). Somente dados sintéticos.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { tokenHash } from '../src/features/accounts/index.js';
import type { NewAccount, StoredAccount } from '../src/storage/accounts.js';
import { type Migration, migrations } from '../src/storage/migrations/index.js';
import { PostgresStorage } from '../src/storage/postgres-storage.js';
import { CURRENT_ACCEPT_VERSION } from '../src/storage/index.js';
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

const linkName = (digit: string) => `wa-${digit.repeat(32)}`;
const FIRST = linkName('a');
const SECOND = linkName('b');
const token = (label: string) => tokenHash(label);

const account = (changes: Partial<NewAccount> = {}): NewAccount => ({
  name: 'sentinela.comum',
  passwordHash: 'scrypt$sintetico$1',
  role: 'common',
  mustChangePassword: false,
  createdAt: NOW,
  ...changes,
});
const administrator = () => account({ name: 'sentinela.admin', role: 'administrator' });

describe('conexões sobre o PostgreSQL real', () => {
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
    await admin.query(
      'DROP TABLE IF EXISTS agent_run, contact_mark, agent, ai_credential, image_file, message, conversation, contact, access, login_attempt, notice, connection, account, schema_migration, sentinel',
    );
    folder = await mkdtemp(join(tmpdir(), 'connections-'));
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

  const rows = async (sql: string) => (await admin.query(sql)).rows;
  const connections = () =>
    rows('SELECT account_id, link_name, link_state FROM connection ORDER BY link_name, account_id');
  const noticeRows = () =>
    rows('SELECT type, count, last_received_at FROM notice ORDER BY connection_id, type');

  async function created(storage: PostgresStorage, data: NewAccount): Promise<StoredAccount> {
    expect(await storage.accounts.create(data)).toBe('created');
    return (await storage.accounts.findByName(data.name)) as StoredAccount;
  }

  /** Conta com um acesso aberto, identificado pelo próprio nome. */
  async function signedIn(storage: PostgresStorage, data: NewAccount = account()) {
    const owner = await created(storage, data);
    const access = token(owner.name);
    expect(
      await storage.accounts.openAccess(owner.id, owner.passwordHash, access, NOW, later(HOUR)),
    ).toBe(true);
    return { owner, access };
  }

  /** Conta com vínculo confirmado. */
  async function linked(storage: PostgresStorage, name: string, data: NewAccount = account()) {
    const session = await signedIn(storage, data);
    expect(await storage.connections.beginLink(session.owner.id, name, session.access, NOW)).toBe(true);
    await storage.connections.confirmLink(name);
    return session;
  }

  /** Banco como o da 003: etapas 1 a 3, com avisos e, se pedido, o administrador. */
  async function fromPrevious(options: { administrator: boolean; notices: boolean }) {
    const previous = await prepared(migrations.slice(0, 3));
    if (options.administrator) {
      await admin.query(
        `INSERT INTO account (id, name, password_hash, role, active, must_change_password, created_at)
         VALUES (gen_random_uuid(), 'sentinela.admin', 'scrypt$sintetico$1', 'administrator', true, false, $1),
                (gen_random_uuid(), 'sentinela.comum', 'scrypt$sintetico$1', 'common', true, false, $1)`,
        [NOW],
      );
    }
    if (options.notices) {
      await admin.query(
        `INSERT INTO notice (type, count, last_received_at)
         VALUES ('messages.upsert', 7, $1), ('connection.update', 2, $1)`,
        [NOW],
      );
    }
    await previous.stop();
  }

  describe('etapa 4', () => {
    const idOf = async (name: string) =>
      (await rows(`SELECT id FROM account WHERE name = '${name}'`))[0]?.id as string;

    it('com administrador, tudo fica na conexão dele, com as mesmas contagens (US3.1 a US3.3)', async () => {
      await fromPrevious({ administrator: true, notices: true });
      const before = await rows('SELECT type, count, last_received_at FROM notice ORDER BY type');
      const storage = await prepared();
      const owner = await idOf('sentinela.admin');
      expect(await connections()).toEqual([
        { account_id: owner, link_name: 'operator', link_state: 'linked' },
      ]);
      expect(await rows('SELECT type, count, last_received_at FROM notice ORDER BY type')).toEqual(before);
      expect((await storage.readNotices(owner)).total).toBe(9);
      expect((await storage.readNotices(await idOf('sentinela.comum'))).total).toBe(0);
      expect(await storage.connections.findLink(owner)).toEqual({ name: 'operator', state: 'linked' });
    });

    it('administrador sem aviso também recebe a conexão preservada', async () => {
      await fromPrevious({ administrator: true, notices: false });
      await prepared();
      expect(await connections()).toEqual([
        { account_id: await idOf('sentinela.admin'), link_name: 'operator', link_state: 'linked' },
      ]);
    });

    it('só com avisos, a conexão fica sem dono e quem for criado depois a recebe (US3.3)', async () => {
      await fromPrevious({ administrator: false, notices: true });
      const storage = await prepared();
      expect(await connections()).toEqual([
        { account_id: null, link_name: 'operator', link_state: 'linked' },
      ]);
      const owner = await created(storage, administrator());
      expect(await connections()).toEqual([
        { account_id: owner.id, link_name: 'operator', link_state: 'linked' },
      ]);
      expect((await storage.readNotices(owner.id)).total).toBe(9);
    });

    it('banco vazio não ganha linha alguma', async () => {
      await prepared();
      expect(await connections()).toEqual([]);
      expect(await noticeRows()).toEqual([]);
    });

    it('a etapa 4 que falha não altera nada e a repetição não duplica (US3.5)', async () => {
      await fromPrevious({ administrator: true, notices: true });
      const columns = () =>
        rows(`SELECT table_name, column_name FROM information_schema.columns
              WHERE table_schema = 'public' ORDER BY 1, 2`);
      const snapshot = async () => [
        await columns(),
        await rows('SELECT * FROM account ORDER BY name'),
        await rows('SELECT * FROM notice ORDER BY type'),
        await rows('SELECT * FROM schema_migration ORDER BY version'),
      ];
      const before = await snapshot();
      let failing = true;
      const flaky = migrations.map((step) =>
        step.version === 4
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
      await vi.waitFor(() => expect(capture.text()).toContain('step 4 failed'), { timeout: 15_000 });
      expect(await snapshot()).toEqual(before);
      failing = false;
      await vi.waitFor(() => expect(storage.isPrepared()).toBe(true), { timeout: 15_000 });
      await prepared();
      expect(await connections()).toHaveLength(1);
      expect((await storage.readNotices(await idOf('sentinela.admin'))).total).toBe(9);
    });

    it('o banco recusa nome ou situação fora do formato, par incompleto e segunda sem dono', async () => {
      const storage = await prepared();
      await storage.connections.adoptPreserved();
      const insert = (name: string | null, state: string | null) =>
        admin.query(
          'INSERT INTO connection (id, account_id, link_name, link_state) VALUES (gen_random_uuid(), NULL, $1, $2)',
          [name, state],
        );
      await expect(insert(FIRST, 'linked')).rejects.toThrow(/connection_unowned_key/);
      await admin.query('DELETE FROM connection');
      for (const [name, state] of [
        ['wa-curto', 'linked'],
        [`${FIRST}\n`, 'linked'],
        [FIRST, 'outra'],
        [FIRST, null],
        [null, 'linked'],
      ] as const) {
        await expect(insert(name, state)).rejects.toThrow(/check constraint/);
      }
    });
  });

  describe('administrador', () => {
    it('criar sem conexão alguma cria a dele com operator; conta comum não cria conexão', async () => {
      const storage = await prepared();
      const owner = await created(storage, administrator());
      await created(storage, account());
      expect(await connections()).toEqual([
        { account_id: owner.id, link_name: 'operator', link_state: 'linked' },
      ]);
    });

    it('criação recusada não mexe na conexão sem dono', async () => {
      const storage = await prepared();
      await created(storage, account({ name: 'sentinela.admin' }));
      await storage.connections.adoptPreserved();
      expect(await storage.accounts.create(administrator())).toBe('name-in-use');
      expect(await connections()).toEqual([
        { account_id: null, link_name: 'operator', link_state: 'linked' },
      ]);
    });

    it('em corrida com adoptPreserved fica uma única conexão, dele', async () => {
      const [first, second] = [await prepared(), await prepared()];
      for (let round = 0; round < 20; round += 1) {
        await admin.query('DELETE FROM connection');
        await admin.query('DELETE FROM account');
        const results = await Promise.all([
          first.accounts.create(administrator()),
          second.connections.adoptPreserved(),
          first.connections.adoptPreserved(),
        ]);
        expect(results[0]).toBe('created');
        const owner = (await first.accounts.findAdministrator()) as StoredAccount;
        expect(await connections()).toEqual([
          { account_id: owner.id, link_name: 'operator', link_state: 'linked' },
        ]);
      }
    });
  });

  describe('vínculos', () => {
    it('adoptPreserved cria uma única conexão sem dono, e só sem conexão alguma', async () => {
      const storage = await prepared();
      expect(await storage.connections.links()).toEqual({ anyConnection: false, links: [] });
      await Promise.all(Array.from({ length: 10 }, () => storage.connections.adoptPreserved()));
      expect(await storage.connections.links()).toEqual({
        anyConnection: true,
        links: [{ name: 'operator', state: 'linked' }],
      });
      await storage.connections.clearLink('operator');
      await storage.connections.adoptPreserved();
      expect(await storage.connections.links()).toEqual({ anyConnection: true, links: [] });
      expect(await connections()).toHaveLength(1);
    });

    it('percorre criação, confirmação, encerramento e remoção, sempre pelo nome', async () => {
      const storage = await prepared();
      const { owner, access } = await signedIn(storage);
      const { connections: store } = storage;
      expect(await store.findLink(owner.id)).toBeUndefined();
      expect(await store.beginLink(owner.id, FIRST, access, NOW)).toBe(true);
      expect(await store.findLink(owner.id)).toEqual({ name: FIRST, state: 'creating' });
      await store.confirmLink(SECOND);
      expect((await store.findLink(owner.id))?.state).toBe('creating');
      await store.confirmLink(FIRST);
      expect((await store.findLink(owner.id))?.state).toBe('linked');
      expect(await store.beginEnding(owner.id, SECOND, access, NOW)).toBe(false);
      expect((await store.findLink(owner.id))?.state).toBe('linked');
      expect(await store.beginEnding(owner.id, FIRST, access, NOW)).toBe(true);
      expect(await store.beginEnding(owner.id, FIRST, access, NOW)).toBe(true);
      // Confirmação atrasada não desfaz o encerramento.
      await store.confirmLink(FIRST);
      expect((await store.findLink(owner.id))?.state).toBe('ending');
      // Vínculo novo substitui o anterior; pedido antigo não o alcança.
      expect(await store.beginLink(owner.id, SECOND, access, NOW)).toBe(true);
      await store.clearLink(FIRST);
      expect(await store.findLink(owner.id)).toEqual({ name: SECOND, state: 'creating' });
      expect(await store.links()).toEqual({
        anyConnection: true,
        links: [{ name: SECOND, state: 'creating' }],
      });
      await store.clearLink(SECOND);
      expect(await store.findLink(owner.id)).toBeUndefined();
      expect(await connections()).toEqual([
        { account_id: owner.id, link_name: null, link_state: null },
      ]);
    });

    it('o acesso de quem pede pode ser o do administrador sobre o vínculo de outra conta', async () => {
      const storage = await prepared();
      const boss = await signedIn(storage, administrator());
      const target = await linked(storage, FIRST);
      expect(await storage.connections.beginEnding(target.owner.id, FIRST, boss.access, NOW)).toBe(true);
    });

    for (const [title, end] of [
      ['encerrado', (s: PostgresStorage, o: StoredAccount) => s.accounts.endAccess(token(o.name))],
      ['expirado', async () => {}],
      ['de conta desativada', (s: PostgresStorage, o: StoredAccount) => s.accounts.setActive(o.id, false)],
      [
        'de conta desativada que manteve a linha',
        async (_: PostgresStorage, o: StoredAccount) => {
          await admin.query('UPDATE account SET active = false WHERE id = $1', [o.id]);
        },
      ],
    ] as const) {
      it(`beginLink e beginEnding são recusados com acesso ${title}`, async () => {
        const storage = await prepared();
        const { owner, access } = await linked(storage, FIRST);
        await end(storage, owner);
        const now = title === 'expirado' ? later(HOUR) : NOW;
        const before = await connections();
        expect(await storage.connections.beginLink(owner.id, SECOND, access, now)).toBe(false);
        expect(await storage.connections.beginEnding(owner.id, FIRST, access, now)).toBe(false);
        expect(await connections()).toEqual(before);
      });
    }

    it('uma saída em curso prevalece sobre beginLink', async () => {
      const storage = await prepared();
      const { owner, access } = await signedIn(storage);
      const holder = new pg.Client(connection);
      await holder.connect();
      try {
        await holder.query('BEGIN');
        await holder.query('DELETE FROM access WHERE token_hash = $1', [access]);
        const beginning = storage.connections.beginLink(owner.id, FIRST, access, NOW);
        await delay(500);
        await holder.query('COMMIT');
        expect(await beginning).toBe(false);
        expect(await connections()).toEqual([]);
      } finally {
        await holder.end();
      }
    });

    it('beginLink simultâneo da mesma conta deixa uma única linha', async () => {
      const storage = await prepared();
      const { owner, access } = await signedIn(storage);
      const names = ['1', '2', '3', '4', '5', '6', '7', '8'].map(linkName);
      const results = await Promise.all(
        names.map((name) => storage.connections.beginLink(owner.id, name, access, NOW)),
      );
      expect(results).toEqual(names.map(() => true));
      expect(await connections()).toHaveLength(1);
      expect(names).toContain((await storage.connections.findLink(owner.id))?.name);
    });
  });

  describe('avisos por vínculo', () => {
    it('somam somente em vínculo vigente (as quatro situações)', async () => {
      const storage = await prepared();
      const { owner, access } = await signedIn(storage);
      const record = (pending = false) => storage.recordNotice(FIRST, 'messages.upsert', pending);
      const total = async () => (await storage.readNotices(owner.id)).total;

      // Sem vínculo.
      expect((await record(true)).counted).toBe(false);
      // `creating`: só enquanto pendente.
      await storage.connections.beginLink(owner.id, FIRST, access, NOW);
      expect((await record(false)).counted).toBe(false);
      expect(await total()).toBe(0);
      expect((await record(true)).counted).toBe(true);
      // `linked` e `ending`.
      await storage.connections.confirmLink(FIRST);
      expect((await record()).counted).toBe(true);
      await storage.connections.beginEnding(owner.id, FIRST, access, NOW);
      expect((await record()).counted).toBe(true);
      expect(await total()).toBe(3);
      // Removido: os avisos ficam, os novos são recusados.
      await storage.connections.clearLink(FIRST);
      expect((await record(true)).counted).toBe(false);
      expect(await total()).toBe(3);
    });

    it('somam na conta certa, também em paralelo; ninguém vê os alheios (SC-001)', async () => {
      const storage = await prepared();
      const boss = await created(storage, administrator());
      const one = await linked(storage, FIRST);
      const two = await linked(storage, SECOND, account({ name: 'sentinela.outra' }));
      await Promise.all(
        Array.from({ length: 90 }, (_, index) =>
          storage.recordNotice(
            index % 3 === 0 ? 'operator' : index % 3 === 1 ? FIRST : SECOND,
            index % 3 === 2 ? 'SENTINELA.evento' : 'messages.upsert',
            false,
          ),
        ),
      );
      for (const owner of [boss, one.owner, two.owner]) {
        expect((await storage.readNotices(owner.id)).total).toBe(30);
      }
      expect(Object.keys((await storage.readNotices(two.owner.id)).types)).toEqual(['other']);
    });

    it.each(['SENTINELA', 'com\u0000nulo', '', FIRST.toUpperCase(), "' OR true --"])(
      'o nome %j não encontra vínculo nem grava',
      async (name) => {
        const storage = await prepared();
        await linked(storage, FIRST);
        expect((await storage.recordNotice(name, 'other', true)).counted).toBe(false);
        expect(await noticeRows()).toEqual([]);
      },
    );

    it('com o vínculo sendo removido ao mesmo tempo, nada é somado depois da remoção', async () => {
      const storage = await prepared();
      const { owner } = await linked(storage, FIRST);
      const record = () => storage.recordNotice(FIRST, 'other', false);
      const holder = new pg.Client(connection);
      await holder.connect();
      try {
        await holder.query('BEGIN');
        await holder.query('UPDATE connection SET link_name = NULL, link_state = NULL');
        const recording = record();
        await delay(500);
        await holder.query('COMMIT');
        expect((await recording).counted).toBe(false);
      } finally {
        await holder.end();
      }
      expect(await noticeRows()).toEqual([]);

      await admin.query("UPDATE connection SET link_name = $1, link_state = 'linked'", [FIRST]);
      const results = await Promise.all([
        ...Array.from({ length: 20 }, record),
        storage.connections.clearLink(FIRST),
        ...Array.from({ length: 20 }, record),
      ]);
      const accepted = results.filter((result) => (result as { counted?: boolean } | undefined)?.counted === true).length;
      expect((await storage.readNotices(owner.id)).total).toBe(accepted);
      expect((await record()).counted).toBe(false);
    });
  });

  describe('início da coleta e aceite junto do vínculo (FR-004, FR-011)', () => {
    const settings = async () =>
      (await rows('SELECT collect_from, accepted_version, accepted_at FROM connection'))[0];

    it('o vínculo grava o início da coleta; sem versão, nada é aceito', async () => {
      const storage = await prepared();
      const { owner, access } = await signedIn(storage);
      expect(await storage.connections.beginLink(owner.id, FIRST, access, NOW)).toBe(true);
      expect(await settings()).toEqual({ collect_from: NOW, accepted_version: null, accepted_at: null });
    });

    it('a versão vigente é aceita na mesma transação do vínculo', async () => {
      const storage = await prepared();
      const { owner, access } = await signedIn(storage);
      expect(
        await storage.connections.beginLink(owner.id, FIRST, access, NOW, CURRENT_ACCEPT_VERSION),
      ).toBe(true);
      expect(await settings()).toEqual({
        collect_from: NOW,
        accepted_version: CURRENT_ACCEPT_VERSION,
        accepted_at: NOW,
      });
    });

    it('versão que não é a vigente não aceita; novo vínculo move o início e mantém o aceite', async () => {
      const storage = await prepared();
      const { owner, access } = await signedIn(storage);
      await storage.connections.beginLink(owner.id, FIRST, access, NOW, CURRENT_ACCEPT_VERSION + 1);
      expect((await settings())?.accepted_version).toBeNull();
      await storage.connections.beginLink(owner.id, FIRST, access, NOW, CURRENT_ACCEPT_VERSION);
      await storage.connections.beginLink(owner.id, SECOND, access, later(HOUR / 2));
      expect(await settings()).toEqual({
        collect_from: later(HOUR / 2),
        accepted_version: CURRENT_ACCEPT_VERSION,
        accepted_at: NOW,
      });
    });

    it('vínculo recusado (acesso vencido) não grava nem aceita', async () => {
      const storage = await prepared();
      const { owner, access } = await signedIn(storage);
      expect(
        await storage.connections.beginLink(owner.id, FIRST, access, later(2 * HOUR), CURRENT_ACCEPT_VERSION),
      ).toBe(false);
      expect(await rows('SELECT 1 FROM connection WHERE account_id IS NOT NULL')).toEqual([]);
    });
  });

  it('sem preparação, as operações de conexão falham como armazenamento indisponível', async () => {
    const storage = create();
    await storage.stop();
    const id = '00000000-0000-0000-0000-000000000000';
    const { connections: store } = storage;
    for (const call of [
      () => store.findLink(id),
      () => store.beginLink(id, FIRST, token('x'), NOW),
      () => store.beginEnding(id, FIRST, token('x'), NOW),
      () => store.confirmLink(FIRST),
      () => store.clearLink(FIRST),
      () => store.links(),
      () => store.adoptPreserved(),
      () => storage.readNotices(id),
      () => storage.recordNotice(FIRST, 'other', false),
    ]) {
      await expect(call()).rejects.toBeInstanceOf(StorageUnavailableError);
    }
  });
});
