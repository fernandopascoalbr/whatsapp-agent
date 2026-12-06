// A aplicação inteira sobre o PostgreSQL real, pela API (pnpm test:storage). Somente dados sintéticos.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { NestExpressApplication } from '@nestjs/platform-express';
import pg from 'pg';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { hashPassword } from '../src/features/accounts/index.js';
import { loadConfig } from '../src/shared/config.js';
import { PostgresStorage } from '../src/storage/postgres-storage.js';
import { captureOutput, type Capture } from '../test/capture-output.js';
import { ADMIN, HEADER, login, PASSWORD as SECRET, signIn } from '../test/accounts.js';
import { FakeEvolution } from '../test/fake-evolution.js';
import { TEST_SECRETS, testEnv } from '../test/test-env.js';

const PASSWORD = process.env.TEST_STORAGE_PASSWORD ?? '';
const connection = {
  host: process.env.TEST_STORAGE_HOST,
  port: Number(process.env.TEST_STORAGE_PORT),
  user: 'app_backend',
  password: PASSWORD,
  database: 'app',
};

const TARGET = 'Sentinela.Alvo';
const PROVISIONAL = 'SENTINELA-senha-provisoria';
const OWN = 'SENTINELA-senha-propria';
const RESET = 'SENTINELA-senha-redefinida';

// Redefinir senha depende da integração (FR-010): uma Evolution falsa responde.
const evolution = new FakeEvolution(TEST_SECRETS.EVOLUTION_API_KEY);

describe('contas pela API sobre o PostgreSQL real', () => {
  let admin: pg.Client;
  let folder: string;
  let capture: Capture;
  const running: { app: NestExpressApplication; storage: PostgresStorage }[] = [];

  beforeAll(async () => {
    expect(PASSWORD, 'execute por pnpm test:storage').not.toBe('');
    admin = new pg.Client(connection);
    admin.on('error', () => {});
    await admin.connect();
    await evolution.start();
  });
  afterAll(async () => {
    await admin.end();
    await evolution.stop();
  });

  beforeEach(async () => {
    await admin.query('DROP TABLE IF EXISTS agent_run, contact_mark, agent, ai_credential, image_file, message, conversation, contact, access, login_attempt, notice, connection, account, schema_migration, sentinel');
    folder = await mkdtemp(join(tmpdir(), 'api-'));
    capture = captureOutput();
  });

  afterEach(async () => {
    for (const instance of running.splice(0)) await close(instance);
    const output = capture.text();
    capture.restore();
    await rm(folder, { recursive: true, force: true });
    expect(output).not.toContain(PASSWORD);
    expect(output).not.toMatch(/sentinela|scrypt/i);
  });

  async function close({ app, storage }: { app: NestExpressApplication; storage: PostgresStorage }) {
    await app.close();
    await storage.stop();
  }

  /** A composição da execução, com o armazenamento real iniciado como em `main.ts`. */
  async function launch(password = PASSWORD) {
    const env = testEnv({
      DATA_DIR: folder,
      EVOLUTION_BASE_URL: evolution.url,
      APP_DB_HOST: connection.host,
      APP_DB_PORT: String(connection.port),
      APP_DB_PASSWORD: password,
    });
    const storage = new PostgresStorage(loadConfig(env));
    const app = await createApp(env, storage);
    await app.init();
    const instance = { app, storage };
    running.push(instance);
    storage.start();
    return instance;
  }

  async function prepared() {
    const instance = await launch();
    await vi.waitFor(() => expect(instance.storage.isPrepared()).toBe(true), { timeout: 15_000 });
    return instance;
  }

  async function createAdministrator(storage: PostgresStorage) {
    const created = await storage.accounts.create({
      name: ADMIN,
      passwordHash: await hashPassword(SECRET),
      role: 'administrator',
      mustChangePassword: false,
      createdAt: new Date(),
    });
    expect(created).toBe('created');
  }

  const get = (app: NestExpressApplication, path: string, cookie = '') =>
    request(app.getHttpServer()).get(path).set('cookie', cookie);

  function send(
    app: NestExpressApplication,
    method: 'post' | 'put' | 'delete',
    path: string,
    cookie: string,
    body?: object,
  ) {
    const server = request(app.getHttpServer());
    return server[method](path)
      .set(...HEADER)
      .set('cookie', cookie)
      .send(body);
  }

  const accessStatus = async (app: NestExpressApplication, cookie: string) =>
    (await get(app, '/api/session', cookie)).status;

  const loginStatus = async (app: NestExpressApplication, password: string) =>
    (await login(app, { name: TARGET, password })).status;

  it('criar, entrar, trocar, desativar, reativar e redefinir; o reinício não revive acesso', async () => {
    const first = await prepared();
    const { app } = first;
    expect((await get(app, '/api/health')).body.administrator).toBe('missing');
    await createAdministrator(first.storage);
    expect((await get(app, '/api/health')).body.administrator).toBe('present');
    const owner = await signIn(app, ADMIN, SECRET);
    const manage = (method: 'post' | 'put', path: string, body: object) =>
      send(app, method, path, owner, body);

    const creations = await Promise.all(
      [TARGET, TARGET.toUpperCase()].map((name) =>
        manage('post', '/api/accounts', { name, password: PROVISIONAL }),
      ),
    );
    expect(creations.map((response) => response.status).sort()).toEqual([201, 409]);
    const listed = (await get(app, '/api/accounts', owner)).body.accounts;
    expect(listed).toHaveLength(2);
    const name = listed[1].name as string;
    expect(listed[1]).toMatchObject({ role: 'common', status: 'active' });

    const used = await signIn(app, name, PROVISIONAL);
    const other = await signIn(app, name, PROVISIONAL);
    expect((await get(app, '/api/session', used)).body.passwordChangeRequired).toBe(true);
    const changed = await send(app, 'put', '/api/session/password', used, {
      currentPassword: PROVISIONAL,
      newPassword: OWN,
    });
    expect(changed.status).toBe(204);
    expect(await accessStatus(app, used)).toBe(200);
    expect(await accessStatus(app, other)).toBe(401);
    expect(await loginStatus(app, PROVISIONAL)).toBe(401);

    const status = (value: string) =>
      manage('put', '/api/accounts/status', { name: TARGET, status: value });
    expect((await status('disabled')).status).toBe(204);
    expect(await accessStatus(app, used)).toBe(401);
    expect(await loginStatus(app, OWN)).toBe(401);
    expect((await status('active')).status).toBe(204);
    expect(await accessStatus(app, used)).toBe(401);

    const beforeReset = await signIn(app, name, OWN);
    const reset = await manage('put', '/api/accounts/password', { name: TARGET, password: RESET });
    expect(reset.status).toBe(204);
    expect(await accessStatus(app, beforeReset)).toBe(401);
    expect(await loginStatus(app, OWN)).toBe(401);
    const kept = await signIn(app, name, RESET);
    const left = await signIn(app, name, RESET);
    expect((await send(app, 'delete', '/api/session', left)).status).toBe(204);

    running.splice(running.indexOf(first), 1);
    await close(first);
    const second = await prepared();
    for (const ended of [used, other, beforeReset, left]) {
      expect(await accessStatus(second.app, ended)).toBe(401);
    }
    expect(await accessStatus(second.app, kept)).toBe(200);
    expect(await accessStatus(second.app, owner)).toBe(200);
    expect(await loginStatus(second.app, RESET)).toBe(200);
  });

  it('com o appdb inalcançável para a aplicação: 503, sem liberar nem negar a senha', async () => {
    const working = await prepared();
    await createAdministrator(working.storage);
    const owner = await signIn(working.app, ADMIN, SECRET);

    const { app } = await launch('SENTINELA-credencial-invalida');
    for (const pending of [
      login(app, { name: ADMIN, password: SECRET }),
      get(app, '/api/session', owner),
      get(app, '/api/accounts', owner),
      send(app, 'post', '/api/accounts', owner, { name: TARGET, password: PROVISIONAL }),
      send(app, 'put', '/api/session/password', owner, {
        currentPassword: SECRET,
        newPassword: OWN,
      }),
    ]) {
      const response = await pending;
      expect(response.status).toBe(503);
      expect(response.body).toEqual({ error: { code: 'STORAGE_UNAVAILABLE' } });
    }
    expect((await get(app, '/api/health')).body.administrator).toBe('unknown');

    expect(await accessStatus(working.app, owner)).toBe(200);
    expect((await get(working.app, '/api/accounts', owner)).body.accounts).toHaveLength(1);
  });
});
