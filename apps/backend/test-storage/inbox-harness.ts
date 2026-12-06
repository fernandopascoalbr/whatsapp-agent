// Apoio dos testes da coleta sobre o PostgreSQL real. Somente dados sintéticos.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, expect, vi } from 'vitest';
import { tokenHash } from '../src/features/accounts/index.js';
import { loadConfig } from '../src/shared/config.js';
import type { NewAccount, StoredAccount } from '../src/storage/accounts.js';
import { CURRENT_ACCEPT_VERSION, type Hooks, type InboundMessage } from '../src/storage/index.js';
import { PostgresStorage } from '../src/storage/postgres-storage.js';
import { type Capture, captureOutput } from '../test/capture-output.js';
import { testEnv } from '../test/test-env.js';

export const PASSWORD = process.env.TEST_STORAGE_PASSWORD ?? '';
export const connection = {
  host: process.env.TEST_STORAGE_HOST,
  port: Number(process.env.TEST_STORAGE_PORT),
  user: 'app_backend',
  password: PASSWORD,
  database: 'app',
};

export const NOW = new Date('2026-01-01T12:00:00.000Z');
export const HOUR = 3_600_000;
export const later = (ms: number) => new Date(NOW.getTime() + ms);
export const LINK = `wa-${'a'.repeat(32)}`;

export const account = (changes: Partial<NewAccount> = {}): NewAccount => ({
  name: 'sentinela.comum',
  passwordHash: 'scrypt$sintetico$1',
  role: 'common',
  mustChangePassword: false,
  createdAt: NOW,
  ...changes,
});

/** Mensagem direta sintética, com o horário bruto em `NOW` mais `offset`. */
export const direct = (id: string, changes: Partial<InboundMessage> = {}): InboundMessage => ({
  externalId: id,
  fromMe: false,
  rawAt: later(60_000),
  kind: 'text',
  text: `texto ${id}`,
  textTruncated: false,
  mediaBytes: null,
  chat: { kind: 'direct', number: '5511999990000', name: 'Contato Sintetico' },
  ...changes,
});

/** Pausas por ponto nomeado: o teste espera a chegada e solta quando quiser. */
export class Pauses implements Hooks {
  private readonly waiting = new Map<string, { reached: () => void; release: Promise<void> }>();
  failAt: string | undefined;

  /** Registra a pausa em `point`; `reached` resolve quando a operação chega nele. */
  pause(point: string) {
    let reach!: () => void;
    let release!: () => void;
    const reached = new Promise<void>((resolve) => (reach = resolve));
    const released = new Promise<void>((resolve) => (release = resolve));
    this.waiting.set(point, { reached: reach, release: released });
    return { reached, release };
  }

  async at(point: string): Promise<void> {
    if (this.failAt === point) throw new Error('falha injetada');
    const pause = this.waiting.get(point);
    if (!pause) return;
    this.waiting.delete(point);
    pause.reached();
    await pause.release;
  }
}

export function useInbox(prefix: string) {
  let admin!: pg.Client;
  let folder = '';
  let capture!: Capture;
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
    folder = await mkdtemp(join(tmpdir(), `${prefix}-`));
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

  async function prepared(hooks?: Hooks) {
    const env = testEnv({
      DATA_DIR: folder,
      APP_DB_HOST: connection.host,
      APP_DB_PORT: String(connection.port),
      APP_DB_PASSWORD: PASSWORD,
    });
    const storage = new PostgresStorage(loadConfig(env), { hooks });
    started.push(storage);
    storage.start();
    await vi.waitFor(() => expect(storage.isPrepared()).toBe(true), { timeout: 15_000 });
    return storage;
  }

  const rows = async (sql: string, values: unknown[] = []) => (await admin.query(sql, values)).rows;
  const count = async (table: string) =>
    Number((await rows(`SELECT count(*) AS total FROM ${table}`))[0]?.total);

  /** Conta com acesso aberto e vínculo `linked`, com o aceite vigente se `accept`. */
  async function linked(
    storage: PostgresStorage,
    options: { accept?: boolean; name?: string; owner?: string } = {},
  ) {
    const data = account(options.owner ? { name: options.owner } : {});
    expect(await storage.accounts.create(data)).toBe('created');
    const owner = (await storage.accounts.findByName(data.name)) as StoredAccount;
    const access = tokenHash(`acesso-sintetico-${data.name}`);
    expect(
      await storage.accounts.openAccess(owner.id, owner.passwordHash, access, NOW, later(8 * HOUR)),
    ).toBe(true);
    const name = options.name ?? LINK;
    expect(
      await storage.connections.beginLink(
        owner.id,
        name,
        access,
        NOW,
        options.accept === false ? undefined : CURRENT_ACCEPT_VERSION,
      ),
    ).toBe(true);
    await storage.connections.confirmLink(name);
    return { owner, access, name };
  }

  /** Espera até `waiting` comandos do app bloqueados em trava (nunca por tempo fixo). */
  const blocked = (waiting = 1) =>
    vi.waitFor(
      async () => {
        const result = await rows(
          `SELECT count(*) AS total FROM pg_stat_activity
           WHERE datname = 'app' AND wait_event_type = 'Lock' AND pid <> pg_backend_pid()`,
        );
        expect(Number(result[0]?.total)).toBeGreaterThanOrEqual(waiting);
      },
      { timeout: 10_000, interval: 25 },
    );

  /** Segunda conexão que segura travas até `release`. */
  async function holder() {
    const client = new pg.Client(connection);
    client.on('error', () => {});
    await client.connect();
    await client.query('BEGIN');
    return {
      client,
      async release(commit = true) {
        await client.query(commit ? 'COMMIT' : 'ROLLBACK');
        await client.end();
      },
    };
  }

  return { admin: () => admin, prepared, rows, count, linked, blocked, holder };
}
