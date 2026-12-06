// Atualização da 005 para a 006 (T030; FR-017, US7.4), no PostgreSQL real: contas, conexões, mensagens e
// contatos da etapa 5 seguem intactos, nenhum agente nasce ligado, a origem antiga não muda e a coleta continua.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadConfig } from '../src/shared/config.js';
import { migrations } from '../src/storage/migrations/index.js';
import { PostgresStorage } from '../src/storage/postgres-storage.js';
import { captureOutput, type Capture } from '../test/capture-output.js';
import { testEnv } from '../test/test-env.js';
import { connection, direct, later, NOW, PASSWORD } from './inbox-harness.js';

const LINK = `wa-${'c'.repeat(32)}`;
const AGENT_TABLES = ['agent_run', 'contact_mark', 'agent', 'ai_credential'];

describe('atualização da etapa 5 para a 6 com a 006 em uso', () => {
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
      `DROP TABLE IF EXISTS ${AGENT_TABLES.join(', ')}, image_file, message, conversation, contact, access, login_attempt, notice, connection, account, schema_migration, sentinel`,
    );
    folder = await mkdtemp(join(tmpdir(), 'agent-upgrade-'));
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

  async function prepared(steps?: typeof migrations) {
    const env = testEnv({
      DATA_DIR: folder,
      APP_DB_HOST: connection.host,
      APP_DB_PORT: String(connection.port),
      APP_DB_PASSWORD: PASSWORD,
    });
    const storage = new PostgresStorage(loadConfig(env), { migrations: steps });
    started.push(storage);
    storage.start();
    await vi.waitFor(() => expect(storage.isPrepared()).toBe(true), { timeout: 15_000 });
    return storage;
  }
  const rows = async (sql: string, values: unknown[] = []) => (await admin.query(sql, values)).rows;
  const snapshot = async () => ({
    accounts: await rows('SELECT id, name, role, active FROM account ORDER BY name'),
    connections: await rows(
      'SELECT id, account_id, link_name, link_state, seal, accepted_version, collect_from, retention_days FROM connection ORDER BY id',
    ),
    contacts: await rows('SELECT id, connection_id, number FROM contact ORDER BY id'),
    conversations: await rows('SELECT id, kind, contact_id FROM conversation ORDER BY id'),
    messages: await rows('SELECT id, origin, kind, text, at FROM message ORDER BY id'),
  });

  it('preserva tudo, nenhum agente ligado, origem antiga intacta e a coleta continua', async () => {
    // Banco como o da 005.
    await prepared(migrations.slice(0, 5));
    await admin.query(
      `INSERT INTO account (id, name, password_hash, role, active, must_change_password, created_at)
       VALUES (gen_random_uuid(), 'sentinela.comum', 'scrypt$sintetico$1', 'common', true, false, $1)`,
      [NOW],
    );
    await admin.query(
      `INSERT INTO connection (id, account_id, link_name, link_state, accepted_version, accepted_at, collect_from)
       SELECT gen_random_uuid(), id, $1, 'linked', 1, $2, $2 FROM account`,
      [LINK, NOW],
    );
    await admin.query(
      `INSERT INTO contact (id, connection_id, seal, number, created_at)
       SELECT gen_random_uuid(), id, 0, '5511999990001', $1 FROM connection`,
      [NOW],
    );
    await admin.query(
      `INSERT INTO conversation (id, connection_id, seal, kind, contact_id, last_at)
       SELECT gen_random_uuid(), connection_id, 0, 'direct', id, $1 FROM contact`,
      [NOW],
    );
    await admin.query(
      `INSERT INTO message (id, connection_id, conversation_id, seal, at, origin, kind, text)
       SELECT gen_random_uuid(), connection_id, id, 0, $1, o, 'text', 'SENTINELA-texto'
       FROM conversation, (VALUES ('received'), ('phone'), ('platform')) AS t(o)`,
      [NOW],
    );
    await Promise.all(started.splice(0).map((storage) => storage.stop()));
    const before = await snapshot();
    expect(before.messages).toHaveLength(3);

    // Etapa 6.
    const storage = await prepared();
    expect(await snapshot()).toEqual(before);
    for (const table of AGENT_TABLES) {
      expect(Number((await rows(`SELECT count(*) AS n FROM ${table}`))[0]?.n), table).toBe(0);
    }
    const accountId = before.accounts[0]?.id as string;
    expect((await storage.agent.config.settings(accountId)).config).toBeNull();
    expect((await storage.inbox.conversations(accountId, { limit: 50 }, later(1000))).items[0]).toMatchObject({
      kind: 'direct',
      manual: false,
    });

    // A coleta continua: nova mensagem é guardada e nenhuma execução nasce (sem agente).
    expect(await storage.recordNotice(LINK, 'messages.upsert', false, direct('nova', { rawAt: later(60_000) }), later(61_000))).toMatchObject({
      stored: true,
    });
    expect(Number((await rows('SELECT count(*) AS n FROM message'))[0]?.n)).toBe(4);
    expect(Number((await rows('SELECT count(*) AS n FROM agent_run'))[0]?.n)).toBe(0);
    expect(
      (await rows("SELECT origin FROM message WHERE text = 'SENTINELA-texto' ORDER BY origin")).map((row) => row.origin),
    ).toEqual(['phone', 'platform', 'received']);
  });
});
