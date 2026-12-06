// Etapa 5 (caixa de entrada) sobre o PostgreSQL real (pnpm test:storage). Somente dados sintéticos.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Migration, migrations } from '../src/storage/migrations/index.js';
import { createInbox } from '../src/storage/migrations/0005-create-inbox.js';
import { PostgresStorage } from '../src/storage/postgres-storage.js';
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
const FIRST = `wa-${'a'.repeat(32)}`;

describe('etapa 5 (caixa de entrada) sobre o PostgreSQL real', () => {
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
    folder = await mkdtemp(join(tmpdir(), 'inbox-schema-'));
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

  async function prepared(steps?: readonly Migration[]) {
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
  const columns = async () =>
    (
      await rows(
        "SELECT column_name FROM information_schema.columns WHERE table_name = 'connection' ORDER BY 1",
      )
    ).map((row) => row.column_name as string);
  const state = async () => ({
    accounts: await rows('SELECT id, name, role FROM account ORDER BY name'),
    connections: await rows(
      'SELECT id, account_id, link_name, link_state FROM connection ORDER BY link_name',
    ),
    notices: await rows('SELECT connection_id, type, count FROM notice ORDER BY type, connection_id'),
  });

  /** Banco como o da 004: administrador, conta comum, conexões e avisos. */
  async function fromPrevious() {
    await prepared(migrations.slice(0, 4));
    await admin.query(
      `INSERT INTO account (id, name, password_hash, role, active, must_change_password, created_at)
       VALUES (gen_random_uuid(), 'sentinela.admin', 'scrypt$sintetico$1', 'administrator', true, false, $1),
              (gen_random_uuid(), 'sentinela.comum', 'scrypt$sintetico$1', 'common', true, false, $1)`,
      [NOW],
    );
    await admin.query(
      `INSERT INTO connection (id, account_id, link_name, link_state)
       SELECT gen_random_uuid(), id, CASE role WHEN 'administrator' THEN 'operator' ELSE $1 END, 'linked'
       FROM account`,
      [FIRST],
    );
    await admin.query(
      `INSERT INTO notice (connection_id, type, count, last_received_at)
       SELECT id, 'messages.upsert', 3, $1 FROM connection`,
      [NOW],
    );
  }

  it('atualiza dados da etapa 4: contagens iguais, 30 dias, sem aceite, sem coleta, selo 0', async () => {
    await fromPrevious();
    const before = await state();
    expect(before.connections).toHaveLength(2);
    await prepared();
    expect(await state()).toEqual(before);
    const settings = await rows(
      `SELECT retention_days, accepted_version, accepted_at, collect_from, seal, erase_seal, sealed_at
       FROM connection`,
    );
    expect(settings).toHaveLength(2);
    for (const row of settings) {
      expect(row).toEqual({
        retention_days: 30,
        accepted_version: null,
        accepted_at: null,
        collect_from: null,
        seal: 0,
        erase_seal: 0,
        sealed_at: null,
      });
    }
    for (const table of ['contact', 'conversation', 'message', 'image_file']) {
      expect(await rows(`SELECT 1 FROM ${table}`)).toEqual([]);
    }
  });

  it('falha na etapa não altera nada e a repetição aplica uma vez só', async () => {
    await fromPrevious();
    const before = await state();
    const columnsBefore = await columns();
    const failing: Migration = {
      ...createInbox,
      up: async (context) => {
        await createInbox.up(context);
        await context.query('SELECT * FROM tabela_inexistente');
      },
    };
    const broken = await (async () => {
      const env = testEnv({
        DATA_DIR: folder,
        APP_DB_HOST: connection.host,
        APP_DB_PORT: String(connection.port),
        APP_DB_PASSWORD: PASSWORD,
      });
      const storage = new PostgresStorage(loadConfig(env), {
        migrations: [...migrations.slice(0, 4), failing],
      });
      started.push(storage);
      storage.start();
      await vi.waitFor(() => expect(capture.text()).toContain('backend: storage pending'), {
        timeout: 15_000,
      });
      return storage;
    })();
    expect(broken.isPrepared()).toBe(false);
    expect(await columns()).toEqual(columnsBefore);
    expect(await rows("SELECT 1 FROM pg_tables WHERE tablename = 'message'")).toEqual([]);
    expect(await state()).toEqual(before);
    await broken.stop();

    await prepared();
    await prepared();
    expect(await state()).toEqual(before);
    expect(await rows('SELECT version FROM schema_migration WHERE version = 5')).toHaveLength(1);
  });

  describe('restrições', () => {
    let connectionId: string;
    let otherId: string;

    beforeEach(async () => {
      await prepared();
      const owner = await rows(
        `INSERT INTO account (id, name, password_hash, role, active, must_change_password, created_at)
         VALUES (gen_random_uuid(), 'sentinela.comum', 'scrypt$sintetico$1', 'common', true, false, $1)
         RETURNING id`,
        [NOW],
      );
      const inserted = await rows(
        `INSERT INTO connection (id, account_id, link_name, link_state)
         VALUES (gen_random_uuid(), $1, $2, 'linked'), (gen_random_uuid(), NULL, 'operator', 'linked')
         RETURNING id, link_name`,
        [owner[0].id, FIRST],
      );
      connectionId = inserted.find((row) => row.link_name === FIRST).id;
      otherId = inserted.find((row) => row.link_name === 'operator').id;
    });

    it('retenção fora de 1 a 180 é recusada; 1 e 180 passam', async () => {
      for (const days of [0, 181]) {
        await expect(
          admin.query('UPDATE connection SET retention_days = $1 WHERE id = $2', [days, connectionId]),
        ).rejects.toThrow();
      }
      for (const days of [1, 180]) {
        await admin.query('UPDATE connection SET retention_days = $1 WHERE id = $2', [days, connectionId]);
      }
    });

    const contact = (id: string, seal: number, number = '5511999990001') =>
      admin.query(
        'INSERT INTO contact (id, connection_id, seal, number, created_at) VALUES (gen_random_uuid(), $1, $2, $3, $4)',
        [id, seal, number, NOW],
      );

    it('unicidade de contato inclui o selo', async () => {
      await contact(connectionId, 0);
      await expect(contact(connectionId, 0)).rejects.toThrow();
      await contact(connectionId, 1);
      await contact(otherId, 0);
    });

    it('unicidade de conversa (contato e grupo) inclui o selo', async () => {
      const ids = new Map<number, string>();
      for (const seal of [0, 1]) {
        await contact(connectionId, seal);
        ids.set(
          seal,
          (await rows('SELECT id FROM contact WHERE connection_id = $1 AND seal = $2', [connectionId, seal]))[0].id,
        );
      }
      const direct = (seal: number) =>
        admin.query(
          `INSERT INTO conversation (id, connection_id, seal, kind, contact_id, last_at)
           VALUES (gen_random_uuid(), $1, $2, 'direct', $3, $4)`,
          [connectionId, seal, ids.get(seal), NOW],
        );
      await direct(0);
      await expect(direct(0)).rejects.toThrow();
      await direct(1);
      const group = (seal: number) =>
        admin.query(
          `INSERT INTO conversation (id, connection_id, seal, kind, group_jid, last_at)
           VALUES (gen_random_uuid(), $1, $2, 'group', '120363000000000001@g.us', $3)`,
          [connectionId, seal, NOW],
        );
      await group(0);
      await expect(group(0)).rejects.toThrow();
      await group(1);
    });

    async function conversation(seal: number) {
      await contact(connectionId, seal, `55119999900${seal}${Math.floor(Math.random() * 9000 + 1000)}`);
      const owner = await rows('SELECT id FROM contact WHERE connection_id = $1 ORDER BY created_at, id DESC', [
        connectionId,
      ]);
      const created = await rows(
        `INSERT INTO conversation (id, connection_id, seal, kind, contact_id, last_at)
         VALUES (gen_random_uuid(), $1, $2, 'direct', $3, $4) RETURNING id`,
        [connectionId, seal, owner[owner.length - 1].id, NOW],
      );
      return created[0].id as string;
    }

    const message = (conversationId: string, seal: number, extra: { external?: string; key?: string } = {}) =>
      admin.query(
        `INSERT INTO message (id, connection_id, conversation_id, seal, external_id, at, origin, kind, send_key)
         VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, 'received', 'text', $6)`,
        [connectionId, conversationId, seal, extra.external ?? null, NOW, extra.key ?? null],
      );

    it('unicidade de mensagem e de chave de envio inclui o selo', async () => {
      const zero = await conversation(0);
      const one = await conversation(1);
      const key = '00000000-0000-4000-8000-000000000001';
      await message(zero, 0, { external: 'ABC' });
      await expect(message(zero, 0, { external: 'ABC' })).rejects.toThrow();
      await message(one, 1, { external: 'ABC' });
      await message(zero, 0, { key });
      await expect(message(zero, 0, { key })).rejects.toThrow();
      await message(one, 1, { key });
      // Sem identificador externo nem chave: sem unicidade.
      await message(zero, 0);
      await message(zero, 0);
    });

    it('a imagem some junto com a mensagem (FR-019)', async () => {
      const conversationId = await conversation(0);
      await message(conversationId, 0);
      const stored = (await rows('SELECT id FROM message'))[0].id;
      await admin.query('INSERT INTO image_file (message_id, data) VALUES ($1, $2)', [stored, Buffer.from([1, 2, 3])]);
      expect(await rows('SELECT 1 FROM image_file')).toHaveLength(1);
      await admin.query('DELETE FROM message WHERE id = $1', [stored]);
      expect(await rows('SELECT 1 FROM image_file')).toEqual([]);
    });
  });
});
