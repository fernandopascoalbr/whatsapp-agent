// Os comandos do administrador sobre o PostgreSQL real, com a aplicação no ar (pnpm test:storage).
// Somente dados sintéticos.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { NestExpressApplication } from '@nestjs/platform-express';
import pg from 'pg';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { type AdminAction, runAdminCommand } from '../src/features/accounts/index.js';
import { loadConfig } from '../src/shared/config.js';
import { PostgresStorage } from '../src/storage/postgres-storage.js';
import { ADMIN, COMMON, login, PASSWORD as SECRET, signIn } from '../test/accounts.js';
import { captureOutput, type Capture } from '../test/capture-output.js';
import { fakeTerminal } from '../test/fake-terminal.js';
import { testEnv } from '../test/test-env.js';

const PASSWORD = process.env.TEST_STORAGE_PASSWORD ?? '';
const connection = {
  host: process.env.TEST_STORAGE_HOST,
  port: Number(process.env.TEST_STORAGE_PORT),
  user: 'app_backend',
  password: PASSWORD,
  database: 'app',
};

const RECOVERED = 'SENTINELA-senha-recuperada';

describe('comandos do administrador sobre o PostgreSQL real', () => {
  let database: pg.Client;
  let folder: string;
  let env: NodeJS.ProcessEnv;
  let capture: Capture;
  let running: { app: NestExpressApplication; storage: PostgresStorage } | undefined;

  beforeAll(async () => {
    expect(PASSWORD, 'execute por pnpm test:storage').not.toBe('');
    database = new pg.Client(connection);
    database.on('error', () => {});
    await database.connect();
  });
  afterAll(() => database.end());

  beforeEach(async () => {
    await database.query(
      'DROP TABLE IF EXISTS agent_run, contact_mark, agent, ai_credential, image_file, message, conversation, contact, access, login_attempt, notice, connection, account, schema_migration, sentinel',
    );
    folder = await mkdtemp(join(tmpdir(), 'admin-'));
    env = testEnv({
      DATA_DIR: folder,
      APP_DB_HOST: connection.host,
      APP_DB_PORT: String(connection.port),
      APP_DB_PASSWORD: PASSWORD,
    });
    capture = captureOutput();
  });

  afterEach(async () => {
    await running?.app.close();
    await running?.storage.stop();
    running = undefined;
    const output = capture.text();
    capture.restore();
    await rm(folder, { recursive: true, force: true });
    expect(output).not.toContain(PASSWORD);
    expect(output).not.toMatch(/sentinela|scrypt/i);
  });

  /** A aplicação no ar, com o armazenamento preparado como em `main.ts`. */
  async function serve() {
    const storage = new PostgresStorage(loadConfig(env));
    const app = await createApp(env, storage);
    await app.init();
    running = { app, storage };
    storage.start();
    await vi.waitFor(() => expect(storage.isPrepared()).toBe(true), { timeout: 15_000 });
    return running;
  }

  /** O comando como processo à parte: a própria conexão, como em `admin.ts`. */
  async function command(action: AdminAction, ...answers: string[]) {
    const config = loadConfig(env);
    const storage = new PostgresStorage(config);
    const fake = fakeTerminal({ tty: false });
    fake.type(answers.map((answer) => `${answer}\n`).join(''));
    fake.end();
    try {
      const code = await runAdminCommand(action, {
        storage,
        terminal: fake.terminal,
        secret: config.appDbPassword,
      });
      expect(fake.written()).not.toMatch(/SENTINELA-|scrypt/);
      return { code, output: fake.written() };
    } finally {
      await storage.stop();
    }
  }

  const sessionStatus = async (app: NestExpressApplication, cookie: string) =>
    (await request(app.getHttpServer()).get('/api/session').set('cookie', cookie)).status;

  const rows = async (sql: string) => (await database.query(sql)).rows;

  it('cria com a aplicação no ar; a segunda criação não altera nada (US1.2, US1.3)', async () => {
    const { app } = await serve();
    expect((await command('create', ADMIN, SECRET, SECRET)).code).toBe(0);
    const created = await rows('SELECT * FROM account');
    expect(created).toHaveLength(1);
    await signIn(app, ADMIN, SECRET);
    const again = await command('create', 'outro.nome', RECOVERED, RECOVERED);
    expect(again.code).toBe(1);
    expect(await rows('SELECT * FROM account')).toEqual(created);
  });

  it('recupera o administrador bloqueado e com acesso aberto, sem reiniciar (US1.9)', async () => {
    const { app, storage } = await serve();
    expect((await command('create', ADMIN, SECRET, SECRET)).code).toBe(0);
    expect(
      await storage.accounts.create({
        name: COMMON,
        passwordHash: (await storage.accounts.findAdministrator())!.passwordHash,
        role: 'common',
        mustChangePassword: false,
        createdAt: new Date(),
      }),
    ).toBe('created');
    const { id } = (await storage.accounts.findAdministrator())!;
    expect((await storage.recordNotice('operator', 'messages.upsert', false)).counted).toBe(true);

    const old = await signIn(app, ADMIN, SECRET);
    const common = await signIn(app, COMMON, SECRET);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await login(app, { name: ADMIN, password: 'SENTINELA-senha-errada' });
      await login(app, { name: COMMON, password: 'SENTINELA-senha-errada' });
    }
    expect((await login(app, { name: ADMIN, password: SECRET })).status).toBe(429);

    const others = () =>
      Promise.all([
        rows("SELECT * FROM account WHERE role = 'common'"),
        rows("SELECT * FROM access WHERE account_id IN (SELECT id FROM account WHERE role = 'common')"),
        storage.readNotices(id),
      ]);
    const before = await others();
    expect(await rows('SELECT * FROM login_attempt')).toHaveLength(2);

    const recovered = await command('recover', RECOVERED, RECOVERED);
    expect(recovered.code).toBe(0);
    expect(recovered.output).toContain(`administrador: ${ADMIN}`);

    expect(await sessionStatus(app, old)).toBe(401);
    expect((await login(app, { name: ADMIN, password: SECRET })).status).toBe(401);
    const renewed = await signIn(app, ADMIN, RECOVERED);
    expect(
      (await request(app.getHttpServer()).get('/api/session').set('cookie', renewed)).body
        .passwordChangeRequired,
    ).toBe(false);
    expect(await sessionStatus(app, common)).toBe(200);
    expect((await login(app, { name: COMMON, password: SECRET })).status).toBe(429);
    expect(await others()).toEqual(before);
  });

  for (const action of ['create', 'recover'] as const) {
    it(`${action} em banco sem etapas falha e nada cria`, async () => {
      const { code, output } = await command(action, ADMIN, SECRET, SECRET);
      expect(code).toBe(1);
      expect(output).toBe('armazenamento não preparado ou indisponível\n');
      expect(
        await rows("SELECT tablename FROM pg_tables WHERE schemaname = 'public'"),
      ).toEqual([]);
    });
  }
});
