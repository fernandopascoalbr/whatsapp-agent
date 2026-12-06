// Etapa 6 (agente de IA) sobre o PostgreSQL real (pnpm test:storage). Somente dados sintéticos.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Migration, migrations } from '../src/storage/migrations/index.js';
import { createAgent } from '../src/storage/migrations/0006-create-agent.js';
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
const AGENT_TABLES = ['agent_run', 'contact_mark', 'agent', 'ai_credential'];
const WINDOWS = JSON.stringify([]);

describe('etapa 6 (agente de IA) sobre o PostgreSQL real', () => {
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
    folder = await mkdtemp(join(tmpdir(), 'agent-schema-'));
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

  function make(steps?: readonly Migration[]) {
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
    const storage = make(steps);
    await vi.waitFor(() => expect(storage.isPrepared()).toBe(true), { timeout: 15_000 });
    return storage;
  }

  const rows = async (sql: string, values: unknown[] = []) => (await admin.query(sql, values)).rows;
  const count = async (table: string) => Number((await rows(`SELECT count(*) AS n FROM ${table}`))[0].n);
  const tables = async () =>
    (await rows("SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY 1")).map(
      (row) => row.tablename as string,
    );
  const state = async () => ({
    accounts: await rows('SELECT id, name, role FROM account ORDER BY name'),
    connections: await rows('SELECT id, account_id, link_name, link_state, seal FROM connection ORDER BY link_name'),
    contacts: await rows('SELECT id, number FROM contact ORDER BY number'),
    conversations: await rows('SELECT id, kind FROM conversation ORDER BY id'),
    messages: await rows('SELECT id, origin, kind, text FROM message ORDER BY id'),
  });

  /** Banco como o da 005: contas, conexões, contatos, conversas e mensagens (inclusive origem existente). */
  async function fromPrevious() {
    await prepared(migrations.slice(0, 5));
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
       FROM conversation, (VALUES ('received'), ('phone')) AS t(o)`,
      [NOW],
    );
  }

  it('atualiza dados da etapa 5: contagens iguais, nenhuma linha em agent, origens intactas', async () => {
    await fromPrevious();
    const before = await state();
    expect(before.connections).toHaveLength(2);
    expect(before.messages).toHaveLength(4);
    await prepared();
    expect(await state()).toEqual(before);
    for (const table of AGENT_TABLES) expect(await count(table)).toBe(0);
    expect(await rows('SELECT version FROM schema_migration WHERE version = 6')).toHaveLength(1);
  });

  it('falha na etapa não altera nada e a repetição aplica uma vez só', async () => {
    await fromPrevious();
    const before = await state();
    const tablesBefore = await tables();
    const failing: Migration = {
      ...createAgent,
      up: async (context) => {
        await createAgent.up(context);
        await context.query('SELECT * FROM tabela_inexistente');
      },
    };
    const broken = make([...migrations.slice(0, 5), failing]);
    await vi.waitFor(() => expect(capture.text()).toContain('backend: storage pending'), {
      timeout: 15_000,
    });
    expect(broken.isPrepared()).toBe(false);
    expect(await tables()).toEqual(tablesBefore);
    expect(await state()).toEqual(before);
    await broken.stop();

    await prepared();
    await prepared();
    expect(await state()).toEqual(before);
    expect(await rows('SELECT version FROM schema_migration WHERE version = 6')).toHaveLength(1);
  });

  describe('restrições', () => {
    let accountId: string;
    let connectionId: string;
    let conversationId: string;
    let messageId: string;

    beforeEach(async () => {
      await fromPrevious();
      await prepared();
      const found = await rows(
        `SELECT c.id AS connection_id, c.account_id, v.id AS conversation_id
         FROM connection c JOIN conversation v ON v.connection_id = c.id
         WHERE c.link_name = $1`,
        [FIRST],
      );
      ({ connection_id: connectionId, account_id: accountId, conversation_id: conversationId } = found[0]);
      messageId = (await rows('SELECT id FROM message WHERE conversation_id = $1 LIMIT 1', [conversationId]))[0].id;
    });

    const newMessage = async () =>
      (
        await rows(
          `INSERT INTO message (id, connection_id, conversation_id, seal, at, origin, kind)
           VALUES (gen_random_uuid(), $1, $2, 0, $3, 'received', 'text') RETURNING id`,
          [connectionId, conversationId, NOW],
        )
      )[0].id as string;

    const run = (
      over: Partial<{ state: string; reason: string | null; mode: string; trigger: string; draft: string | null }> = {},
    ) =>
      admin.query(
        `INSERT INTO agent_run (id, connection_id, conversation_id, trigger_message_id, seal, state, reason, mode,
                                due_at, draft_text, created_at, updated_at)
         VALUES (gen_random_uuid(), $1, $2, $3, 0, $4, $5, $6, $7, $8, $7, $7)`,
        [
          connectionId,
          conversationId,
          over.trigger ?? messageId,
          over.state ?? 'waiting',
          over.reason ?? null,
          over.mode ?? 'approval',
          NOW,
          over.draft ?? null,
        ],
      );

    const agent = (over: Record<string, unknown> = {}) => {
      const values = {
        provider: 'anthropic',
        model: 'modelo-sintetico',
        mode: 'approval',
        prompt: null,
        paused_reason: null,
        windows: WINDOWS,
        ...over,
      };
      return admin.query(
        `INSERT INTO agent (connection_id, provider, model, mode, prompt, paused_reason, windows, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)`,
        [connectionId, values.provider, values.model, values.mode, values.prompt, values.paused_reason, values.windows, NOW],
      );
    };

    it('agente: valores padrão e uma linha por conexão', async () => {
      await admin.query('INSERT INTO agent (connection_id, windows, updated_at) VALUES ($1, $2::jsonb, $3)', [
        connectionId,
        WINDOWS,
        NOW,
      ]);
      const row = (await rows('SELECT * FROM agent'))[0];
      expect(row).toMatchObject({ enabled: false, mode: 'approval', timezone: 'UTC', rule_version: 0, prompt: null });
      await expect(agent()).rejects.toThrow();
    });

    it('CHECK de provedor, modo, motivo de pausa, modelo, fuso e janelas', async () => {
      await expect(agent({ provider: 'outro' })).rejects.toThrow();
      await expect(agent({ mode: 'outro' })).rejects.toThrow();
      await expect(agent({ paused_reason: 'outro' })).rejects.toThrow();
      await expect(agent({ model: '' })).rejects.toThrow();
      await expect(agent({ model: 'm'.repeat(129) })).rejects.toThrow();
      await expect(agent({ windows: '{}' })).rejects.toThrow();
      await expect(
        admin.query(
          `INSERT INTO agent (connection_id, timezone, windows, updated_at) VALUES ($1, $2, $3::jsonb, $4)`,
          [connectionId, 'x'.repeat(65), WINDOWS, NOW],
        ),
      ).rejects.toThrow();
      await agent({ paused_reason: 'token_unreadable', model: 'm'.repeat(128), mode: 'automatic' });
    });

    it('prompt de 4.000 caracteres passa; 4.001 é recusado', async () => {
      await expect(agent({ prompt: 'p'.repeat(4001) })).rejects.toThrow();
      await agent({ prompt: 'p'.repeat(4000) });
    });

    it('credencial: provedor e máscara validados; chave primária por conta e provedor', async () => {
      const insert = (provider: string, mask: string, secret: Buffer = Buffer.from([1, 2, 3])) =>
        admin.query(
          'INSERT INTO ai_credential (account_id, provider, secret, mask, created_at) VALUES ($1, $2, $3, $4, $5)',
          [accountId, provider, secret, mask, NOW],
        );
      await expect(insert('outro', '••••1234')).rejects.toThrow();
      await expect(insert('openai', 'm'.repeat(17))).rejects.toThrow();
      await insert('openai', '••••1234');
      await expect(insert('openai', '••••1234')).rejects.toThrow();
      await insert('anthropic', '••••1234', Buffer.from('v1-bytes'));
      const types = await rows(
        "SELECT column_name, data_type FROM information_schema.columns WHERE table_name = 'ai_credential' ORDER BY 1",
      );
      expect(types).toContainEqual({ column_name: 'secret', data_type: 'bytea' });
      expect(types.map((row) => row.column_name)).toEqual(['account_id', 'created_at', 'mask', 'provider', 'secret']);
    });

    it('marca de contato: número validado e único por conexão', async () => {
      const mark = (number: string) =>
        admin.query('INSERT INTO contact_mark (connection_id, number, created_at) VALUES ($1, $2, $3)', [
          connectionId,
          number,
          NOW,
        ]);
      await expect(mark('1234')).rejects.toThrow();
      await expect(mark('55119999900ab')).rejects.toThrow();
      await mark('5511999990001');
      await expect(mark('5511999990001')).rejects.toThrow();
    });

    it('CHECK de estado, motivo e modo da execução; texto do rascunho até 4.096', async () => {
      await expect(run({ state: 'outro' })).rejects.toThrow();
      await expect(run({ state: 'ignored', reason: 'outro' })).rejects.toThrow();
      await expect(run({ mode: 'outro' })).rejects.toThrow();
      await expect(run({ state: 'draft', draft: 'd'.repeat(4097) })).rejects.toThrow();
      await run({ state: 'draft', draft: 'd'.repeat(4096) });
      for (const [index, reason] of ['group', 'interrupted', 'user', 'replaced'].entries()) {
        const trigger = await newMessage();
        await run({ state: index % 2 ? 'failed' : 'ignored', reason, trigger });
      }
    });

    it('no máximo uma execução waiting por conversa', async () => {
      await run({ state: 'waiting' });
      await expect(run({ state: 'waiting', trigger: await newMessage() })).rejects.toThrow();
      await run({ state: 'calling', trigger: await newMessage() });
      await run({ state: 'sent', trigger: await newMessage() });
    });

    it('unicidade de gatilho, salvo obsoleto', async () => {
      await run({ state: 'ignored', reason: 'group' });
      await expect(run({ state: 'failed', reason: 'empty' })).rejects.toThrow();
      await run({ state: 'obsolete' });
      await run({ state: 'obsolete' });
    });

    it('a execução cai com a mensagem de gatilho e, sem mensagens, com a conversa', async () => {
      await run({ state: 'draft', draft: 'SENTINELA-rascunho' });
      expect(await count('agent_run')).toBe(1);
      await admin.query('DELETE FROM message WHERE id = $1', [messageId]);
      expect(await count('agent_run')).toBe(0);
      await admin.query('DELETE FROM message WHERE conversation_id = $1', [conversationId]);
      await admin.query('DELETE FROM conversation WHERE id = $1', [conversationId]);
      expect(await count('agent_run')).toBe(0);
    });

    it('a coluna de token em claro não existe em nenhuma tabela do agente', async () => {
      const cols = await rows(
        `SELECT table_name, column_name FROM information_schema.columns
         WHERE table_name = ANY($1) AND (column_name ~ 'token|key' OR column_name = 'secret' AND data_type <> 'bytea')`,
        [AGENT_TABLES],
      );
      expect(cols).toEqual([]);
    });
  });
});
