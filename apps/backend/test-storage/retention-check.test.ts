// check:retention contra o PostgreSQL real (pnpm test:storage): o inventário e as contagens da
// estrutura migrada passam; estrutura extra e conteúdo vencido ou órfão reprovam. Dados sintéticos.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error módulo .mjs sem declaração de tipos
import { INVENTORY_QUERY, inventoryProblems, ROWS_QUERY, rowProblems } from '../../../infra/scripts/check-retention.mjs';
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

describe('check:retention sobre o PostgreSQL real', () => {
  let admin: pg.Client;
  let folder: string;
  let capture: Capture;
  let storage: PostgresStorage;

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
    folder = await mkdtemp(join(tmpdir(), 'retention-check-'));
    capture = captureOutput();
    storage = new PostgresStorage(
      loadConfig(
        testEnv({
          DATA_DIR: folder,
          APP_DB_HOST: connection.host,
          APP_DB_PORT: String(connection.port),
          APP_DB_PASSWORD: PASSWORD,
        }),
      ),
    );
    storage.start();
    await vi.waitFor(() => expect(storage.isPrepared()).toBe(true), { timeout: 15_000 });
  });

  afterEach(async () => {
    await storage.stop();
    const output = capture.text();
    capture.restore();
    await rm(folder, { recursive: true, force: true });
    expect(output).not.toContain(PASSWORD);
  });

  const lines = async (sql: string) =>
    (await admin.query({ text: sql, rowMode: 'array' })).rows.map((row) => String(row[0]));
  const inventory = async () => inventoryProblems(await lines(INVENTORY_QUERY));
  const rowProblemsNow = async () => rowProblems(await lines(ROWS_QUERY));

  /** Conta com conexão (retenção de 30 dias, como as existentes). */
  async function connectionId() {
    const owner = await admin.query(
      `INSERT INTO account (id, name, password_hash, role, active, must_change_password, created_at)
       VALUES (gen_random_uuid(), 'sintetica', $1, 'common', true, false, now()) RETURNING id`,
      [['scrypt', '16384', '8', '1', 'A'.repeat(22), 'B'.repeat(43)].join('$')],
    );
    const created = await admin.query(
      `INSERT INTO connection (id, account_id, link_name, link_state)
       VALUES (gen_random_uuid(), $1, $2, 'linked') RETURNING id`,
      [owner.rows[0].id, `wa-${'a'.repeat(32)}`],
    );
    return created.rows[0].id as string;
  }

  /** Contato, conversa e uma mensagem `minutesPastRetention` minutos além do prazo (negativo: dentro). */
  async function content(id: string, minutesPastRetention: number) {
    const contact = await admin.query(
      `INSERT INTO contact (id, connection_id, seal, number, created_at)
       VALUES (gen_random_uuid(), $1, 0, $2, now()) RETURNING id`,
      [id, String(55_119_999_90_000 + minutesPastRetention + 1000)],
    );
    const conversation = await admin.query(
      `INSERT INTO conversation (id, connection_id, seal, kind, contact_id, last_at)
       VALUES (gen_random_uuid(), $1, 0, 'direct', $2, now()) RETURNING id`,
      [id, contact.rows[0].id],
    );
    await admin.query(
      `INSERT INTO message (id, connection_id, conversation_id, seal, at, origin, kind, text)
       VALUES (gen_random_uuid(), $1, $2, 0,
         now() - interval '30 days' - make_interval(mins => $3::int), 'received', 'text', 'texto sintetico')`,
      [id, conversation.rows[0].id, minutesPastRetention],
    );
    return { contactId: contact.rows[0].id as string, conversationId: conversation.rows[0].id as string };
  }

  it('a estrutura migrada, vazia, passa no inventário e nas contagens', async () => {
    expect(await inventory()).toEqual([]);
    expect(await rowProblemsNow()).toEqual([]);
  });

  it('conteúdo dentro do prazo passa', async () => {
    await content(await connectionId(), -60);
    expect(await inventory()).toEqual([]);
    expect(await rowProblemsNow()).toEqual([]);
  });

  it('tabela e coluna extras reprovam', async () => {
    await admin.query('CREATE TABLE message_body (id uuid)');
    expect(await inventory()).toEqual([
      'app.public.message_body: relação não declarado',
      'app.public.message_body.id: coluna ou tipo não declarado',
    ]);
    await admin.query('DROP TABLE message_body');
    expect(await inventory()).toEqual([]);

    await admin.query('ALTER TABLE message ADD COLUMN extra text');
    expect(await inventory()).toEqual(['app.public.message.extra: coluna ou tipo não declarado']);
    await admin.query('ALTER TABLE message DROP COLUMN extra');

    await admin.query('CREATE INDEX message_extra ON message (origin)');
    expect(await inventory()).toEqual(['app.public.message_extra: relação não declarado']);
  });

  it('59 minutos além do prazo passa; 61 minutos reprova só essa linha', async () => {
    const id = await connectionId();
    await content(id, 59);
    expect(await rowProblemsNow()).toEqual([]);
    await content(id, 61);
    expect(await rowProblemsNow()).toEqual([
      'app.public.message.at: 1 linha(s) com horário além do prazo da conexão mais 1 hora',
    ]);
  });

  it('o prazo é o da conexão: com 7 dias, 8 dias de idade reprova', async () => {
    const id = await connectionId();
    await admin.query('UPDATE connection SET retention_days = 7 WHERE id = $1', [id]);
    await content(id, -60); // 30 dias menos 1 hora: vencida para 7 dias
    expect(await rowProblemsNow()).toEqual([
      'app.public.message.at: 1 linha(s) com horário além do prazo da conexão mais 1 hora',
    ]);
  });

  it('conversa sem mensagem e contato sem conversa reprovam', async () => {
    const id = await connectionId();
    const { conversationId, contactId } = await content(id, -60);
    await admin.query('DELETE FROM message WHERE conversation_id = $1', [conversationId]);
    expect(await rowProblemsNow()).toEqual(['app.public.conversation.messages: 1 linha(s) sem mensagem']);
    await admin.query('DELETE FROM conversation WHERE id = $1', [conversationId]);
    expect(await rowProblemsNow()).toEqual(['app.public.contact.conversations: 1 linha(s) sem conversa']);
    await admin.query('DELETE FROM contact WHERE id = $1', [contactId]);
    expect(await rowProblemsNow()).toEqual([]);
  });
  describe('tabelas do agente (etapa 6)', () => {
    async function run(id: string, conversationId: string, minutesAgo: number) {
      const message = await admin.query(
        `INSERT INTO message (id, connection_id, conversation_id, seal, at, origin, kind, text)
         VALUES (gen_random_uuid(), $1, $2, 0, now(), 'received', 'text', 'texto sintetico') RETURNING id`,
        [id, conversationId],
      );
      await admin.query(
        `INSERT INTO agent_run (id, connection_id, conversation_id, trigger_message_id, seal, state, mode, due_at,
                                created_at, updated_at)
         VALUES (gen_random_uuid(), $1, $2, $3, 0, 'ignored', 'approval', now(),
                 now() - interval '30 days' - make_interval(mins => $4::int), now())`,
        [id, conversationId, message.rows[0].id, minutesAgo],
      );
    }

    it('estrutura declarada e vazia passa; coluna extra em agent e tabela nova reprovam', async () => {
      expect(await inventory()).toEqual([]);
      await admin.query('ALTER TABLE agent ADD COLUMN contexto text');
      expect(await inventory()).toEqual(['app.public.agent.contexto: coluna ou tipo não declarado']);
      await admin.query('ALTER TABLE agent DROP COLUMN contexto');
      await admin.query('CREATE TABLE agent_memory (id uuid)');
      expect((await inventory()).length).toBe(2);
      await admin.query('DROP TABLE agent_memory');
      expect(await inventory()).toEqual([]);
    });

    it('execução: 59 minutos além da retenção passa; 61 reprova só essa linha', async () => {
      const id = await connectionId();
      const { conversationId } = await content(id, -60);
      await run(id, conversationId, 59);
      expect(await rowProblemsNow()).toEqual([]);
      await run(id, conversationId, 61);
      expect(await rowProblemsNow()).toEqual([
        'app.public.agent_run.at: 1 linha(s) com horário além do prazo da conexão mais 1 hora',
      ]);
    });

    it('marca sem contato do número reprova; com contato passa', async () => {
      const id = await connectionId();
      await admin.query(
        'INSERT INTO contact_mark (connection_id, number, created_at) VALUES ($1, $2, now())',
        [id, '5511888880001'],
      );
      expect(await rowProblemsNow()).toEqual(['app.public.contact_mark.contacts: 1 linha(s) sem contato do número']);
      await admin.query(
        "INSERT INTO contact (id, connection_id, seal, number, created_at) VALUES (gen_random_uuid(), $1, 0, '5511888880001', now())",
        [id],
      );
      await admin.query(
        `INSERT INTO conversation (id, connection_id, seal, kind, contact_id, last_at)
         SELECT gen_random_uuid(), $1, 0, 'direct', id, now() FROM contact`,
        [id],
      );
      await admin.query(
        `INSERT INTO message (id, connection_id, conversation_id, seal, at, origin, kind)
         SELECT gen_random_uuid(), $1, id, 0, now(), 'received', 'text' FROM conversation`,
        [id],
      );
      expect(await rowProblemsNow()).toEqual([]);
    });

    it('segredo com texto de sentinela reprova, sem imprimir o valor', async () => {
      const id = await connectionId();
      const owner = (await admin.query('SELECT account_id FROM connection WHERE id = $1', [id])).rows[0].account_id;
      const save = (secret: Buffer, provider: string) =>
        admin.query(
          "INSERT INTO ai_credential (account_id, provider, secret, mask, created_at) VALUES ($1, $2, $3, '••••1234', now())",
          [owner, provider, secret],
        );
      await save(Buffer.from([1, 2, 3, 4, 5, 6, 7, 8]), 'openai');
      expect(await rowProblemsNow()).toEqual([]);
      await save(Buffer.from('v1-SENTINELA-token'), 'anthropic');
      const problems = await rowProblemsNow();
      expect(problems).toEqual(['app.public.ai_credential.secret: 1 linha(s) com texto em claro']);
      expect(problems.join()).not.toContain('SENTINELA-token');
    });
  });
});
