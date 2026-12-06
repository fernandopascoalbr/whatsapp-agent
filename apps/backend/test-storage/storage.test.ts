// Contra PostgreSQL real (pnpm test:storage). Somente dados sintéticos.
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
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

const AT = '2026-01-01T12:00:00.000Z';
const LEGACY = JSON.stringify({
  total: 3,
  lastReceivedAt: AT,
  types: {
    'messages.upsert': { count: 2, lastReceivedAt: AT },
    'connection.update': { count: 1, lastReceivedAt: AT },
  },
});

describe('armazenamento sobre o PostgreSQL real', () => {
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
    folder = await mkdtemp(join(tmpdir(), 'storage-'));
    capture = captureOutput();
  });

  afterEach(async () => {
    await Promise.all(started.splice(0).map((storage) => storage.stop()));
    const output = capture.text();
    capture.restore();
    await rm(folder, { recursive: true, force: true });
    expect(output).not.toContain(PASSWORD);
    expect(output).not.toContain('SENTINELA');
  });

  function create(options: { steps?: readonly Migration[]; password?: string } = {}) {
    const env = testEnv({
      DATA_DIR: folder,
      APP_DB_HOST: connection.host,
      APP_DB_PORT: String(connection.port),
      APP_DB_PASSWORD: options.password ?? PASSWORD,
    });
    const storage = new PostgresStorage(loadConfig(env), { migrations: options.steps });
    started.push(storage);
    storage.start();
    return storage;
  }

  async function prepared(options: Parameters<typeof create>[0] = {}) {
    const storage = create(options);
    await vi.waitFor(() => expect(storage.isPrepared()).toBe(true), { timeout: 15_000 });
    return storage;
  }

  /** Espera a primeira tentativa registrar a causa. */
  const pending = (cause: string) =>
    vi.waitFor(() => expect(capture.text()).toContain(`backend: storage pending (${cause})`), {
      timeout: 15_000,
    });

  const versions = async () =>
    (await admin.query('SELECT version, name FROM schema_migration ORDER BY version')).rows;

  const tables = async () =>
    (
      await admin.query("SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY 1")
    ).rows.map((row) => row.tablename as string);

  const count = async () =>
    Number((await admin.query('SELECT coalesce(sum(count), 0) AS total FROM notice')).rows[0].total);

  /** O administrador, que fica com a conexão preservada: os avisos de `operator` são dele. */
  async function owner(storage: PostgresStorage) {
    await storage.accounts.create({
      name: 'dono.sintetico',
      passwordHash: 'scrypt$sintetico$1',
      role: 'administrator',
      mustChangePassword: false,
      createdAt: new Date(AT),
    });
    return (await storage.accounts.findAdministrator())!.id;
  }
  const record = (storage: PostgresStorage, event: string) =>
    storage.recordNotice('operator', event, false);
  const read = async (storage: PostgresStorage) => storage.readNotices(await owner(storage));

  const KNOWN = [
    { version: 1, name: 'create-notice' },
    { version: 2, name: 'import-legacy-notices' },
    { version: 3, name: 'create-accounts' },
    { version: 4, name: 'create-connection' },
    { version: 5, name: 'create-inbox' },
    { version: 6, name: 'create-agent' },
  ];
  const TABLES = [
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
  ];

  it('banco vazio fica preparado, na ordem das etapas', async () => {
    const storage = await prepared();
    expect(await storage.isAvailable()).toBe(true);
    expect(await versions()).toEqual(KNOWN);
    expect(await tables()).toEqual(TABLES);
    expect(await read(storage)).toEqual({ total: 0, lastReceivedAt: null, types: {} });
    expect(capture.text()).toContain('backend: storage prepared');
  });

  it('repetir não reaplica nenhuma etapa e preserva os dados', async () => {
    const first = await prepared();
    await owner(first);
    await record(first, 'messages.upsert');
    const applied = vi.fn();
    const spied = migrations.map((step) => ({ ...step, up: applied }));
    const second = await prepared({ steps: spied });
    expect(applied).not.toHaveBeenCalled();
    expect(await versions()).toEqual(KNOWN);
    expect((await read(second)).total).toBe(1);
  });

  it('duas preparações simultâneas aplicam cada etapa uma única vez', async () => {
    await writeFile(join(folder, 'notices.json'), LEGACY);
    await Promise.all([prepared(), prepared()]);
    expect(await versions()).toEqual(KNOWN);
    expect(await count()).toBe(3);
  });

  it('etapa que falha não deixa efeito e preserva os dados', async () => {
    const first = await prepared();
    const id = await owner(first);
    await record(first, 'other');
    const broken: Migration = {
      version: 7,
      name: 'broken',
      up: async ({ query }) => {
        await query('CREATE TABLE sentinel (value text)');
        await query('DELETE FROM notice');
        await query('SELECT * FROM tabela_inexistente');
      },
    };
    const second = create({ steps: [...migrations, broken] });
    await pending('step 7 failed');
    expect(second.isPrepared()).toBe(false);
    await expect(second.readNotices(id)).rejects.toBeInstanceOf(StorageUnavailableError);
    expect(await tables()).toEqual(TABLES);
    expect(await versions()).toEqual(KNOWN);
    expect(await count()).toBe(1);
  });

  it('versão mais nova que a do código falha sem alterar nada', async () => {
    const first = await prepared();
    await owner(first);
    await record(first, 'other');
    await admin.query("INSERT INTO schema_migration (version, name) VALUES (99, 'futura')");
    const before = [await tables(), await versions(), await count()];
    const second = create();
    await pending('newer version');
    expect(second.isPrepared()).toBe(false);
    expect([await tables(), await versions(), await count()]).toEqual(before);
    // Quem já estava preparado percebe a divergência e para de usar.
    expect(await first.isAvailable()).toBe(false);
    await expect(record(first, 'other')).rejects.toBeInstanceOf(StorageUnavailableError);
    expect(await count()).toBe(1);
  });

  it('importa o registro antigo exatamente uma vez, sem alterar o arquivo', async () => {
    const file = join(folder, 'notices.json');
    await writeFile(file, LEGACY);
    const first = await prepared();
    expect(await read(first)).toEqual(JSON.parse(LEGACY));
    await record(first, 'messages.upsert');
    const second = await prepared();
    expect((await read(second)).total).toBe(4);
    expect(await readFile(file, 'utf8')).toBe(LEGACY);
  });

  it('registro inválido resolve a importação sem registros', async () => {
    await writeFile(join(folder, 'notices.json'), '{"total": SENTINELA');
    const storage = await prepared();
    expect((await read(storage)).total).toBe(0);
    expect(await versions()).toEqual(KNOWN);
  });

  it('importação interrompida não deixa efeito e é concluída sem contar em dobro', async () => {
    await writeFile(join(folder, 'notices.json'), LEGACY);
    const interrupted = migrations.map((step) =>
      step.version === 2
        ? {
            ...step,
            up: async (context: Parameters<Migration['up']>[0]) => {
              await step.up(context);
              throw new Error('queda no meio');
            },
          }
        : step,
    );
    const first = create({ steps: interrupted });
    await pending('step 2 failed');
    await first.stop();
    expect(await versions()).toEqual(KNOWN.slice(0, 1));
    expect(await count()).toBe(0);
    await prepared();
    expect(await count()).toBe(3);
    expect(await versions()).toEqual(KNOWN);
  });

  it('erro de leitura deixa a importação pendente; corrigida a causa, importa uma vez', async () => {
    const file = join(folder, 'notices.json');
    await mkdir(file);
    const storage = create();
    await pending('legacy notices unreadable');
    expect(storage.isPrepared()).toBe(false);
    expect(await versions()).toEqual(KNOWN.slice(0, 1));
    await rm(file, { recursive: true });
    await writeFile(file, LEGACY);
    await vi.waitFor(() => expect(storage.isPrepared()).toBe(true), { timeout: 15_000 });
    expect(await count()).toBe(3);
  });

  it('100 gravações simultâneas somam exatamente 100', async () => {
    const storage = await prepared();
    const types = ['messages.upsert', 'connection.update', 'SENTINELA.evento', 'messages.upsert'];
    await owner(storage);
    await Promise.all(
      Array.from({ length: 100 }, (_, index) => record(storage, types[index % 4] as string)),
    );
    const notices = await read(storage);
    expect(notices.total).toBe(100);
    expect(notices.types['messages.upsert']?.count).toBe(50);
    expect(notices.types['connection.update']?.count).toBe(25);
    expect(notices.types.other?.count).toBe(25);
    expect(Object.keys(notices.types)).toHaveLength(3);
  });

  async function locked() {
    const holder = new pg.Client(connection);
    await holder.connect();
    await holder.query('BEGIN');
    await holder.query('LOCK TABLE notice IN ACCESS EXCLUSIVE MODE');
    return async () => {
      await holder.query('ROLLBACK');
      await holder.end();
    };
  }

  it('bloqueio liberado aos 3 s ainda confirma a gravação', async () => {
    const storage = await prepared();
    await owner(storage);
    const release = await locked();
    const began = Date.now();
    const recording = record(storage, 'other');
    await delay(3000);
    await release();
    await recording;
    expect(Date.now() - began).toBeLessThan(4000);
    expect(await count()).toBe(1);
  });

  it('bloqueio permanente falha em até 4 s e nada é gravado depois', async () => {
    const storage = await prepared();
    const id = await owner(storage);
    const release = await locked();
    const began = Date.now();
    const results = await Promise.allSettled([
      record(storage, 'other'),
      storage.readNotices(id),
    ]);
    expect(Date.now() - began).toBeLessThan(4000);
    for (const result of results) {
      expect(result.status).toBe('rejected');
      expect((result as PromiseRejectedResult).reason).toBeInstanceOf(StorageUnavailableError);
    }
    await release();
    await delay(1500);
    expect(await count()).toBe(0);
    await record(storage, 'other');
    expect(await count()).toBe(1);
  });

  it('senha errada não prepara nem dá acesso', async () => {
    const storage = create({ password: 'senha-errada-sintetica' });
    await pending('credentials refused');
    expect(storage.isPrepared()).toBe(false);
    expect(await storage.isAvailable()).toBe(false);
    expect(await tables()).toEqual([]);
    expect(capture.text()).not.toContain('senha-errada-sintetica');
  });

  it('derrubar as conexões do backend não encerra o processo e ele volta a funcionar', async () => {
    const storage = await prepared();
    await owner(storage);
    await Promise.all(Array.from({ length: 5 }, () => record(storage, 'other')));
    const { rows } = await admin.query(
      'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE usename = current_user AND pid <> pg_backend_pid()',
    );
    expect(rows.length).toBeGreaterThan(0);
    await delay(500);
    await vi.waitFor(async () => expect(await storage.isAvailable()).toBe(true), {
      timeout: 15_000,
    });
    await record(storage, 'other');
    expect((await read(storage)).total).toBe(6);
    expect(storage.isPrepared()).toBe(true);
  });
});
