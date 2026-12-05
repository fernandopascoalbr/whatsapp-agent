import { randomBytes } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { captureOutput, type Capture } from './capture-output.js';
import { FakeEvolution } from './fake-evolution.js';
import { FakeStorage } from './fake-storage.js';
import { TEST_SECRETS, testEnv } from './test-env.js';

const SECRET = TEST_SECRETS.OPERATOR_SECRET;
const HEADER = ['x-requested-with', 'whatsapp-agent'] as const;
const EIGHT_HOURS = 8 * 60 * 60 * 1000;

const PROTECTED = [
  ['get', '/api/operator/session'],
  ['delete', '/api/operator/session'],
  ['get', '/api/whatsapp/session'],
  ['post', '/api/whatsapp/session/pairing'],
  ['delete', '/api/whatsapp/session'],
  ['get', '/api/whatsapp/notices'],
] as const;

describe('acesso de operador', () => {
  const evolution = new FakeEvolution(TEST_SECRETS.EVOLUTION_API_KEY);
  let app: NestExpressApplication;
  // O acesso de operador não depende do armazenamento: todo este arquivo roda com ele fora.
  const storage = new FakeStorage({ prepared: false, available: false });
  let capture: Capture;
  const tokens: string[] = [];

  beforeAll(async () => {
    await evolution.start();
    app = await createApp(testEnv({ EVOLUTION_BASE_URL: evolution.url }), storage);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    await evolution.stop();
  });

  beforeEach(() => {
    evolution.reset();
    storage.calls = [];
    capture = captureOutput();
  });

  afterEach(() => {
    const output = capture.text();
    capture.restore();
    vi.useRealTimers();
    expect(output).not.toContain('SENTINELA');
    for (const token of tokens) expect(output).not.toContain(token);
  });

  const http = () => request(app.getHttpServer());

  const login = (body: unknown = { secret: SECRET }) =>
    http()
      .post('/api/operator/session')
      .set(...HEADER)
      .send(body as object);

  async function session(): Promise<string> {
    const response = await login();
    expect(response.status).toBe(204);
    const cookie = String(response.headers['set-cookie']).split(';')[0] as string;
    tokens.push(cookie.split('=')[1] as string);
    return cookie;
  }

  function call(method: 'get' | 'post' | 'delete', path: string, cookie?: string) {
    const pending = http()[method](path).set(...HEADER);
    return cookie ? pending.set('cookie', cookie) : pending;
  }

  it('segredo correto → 204 e cookie restrito', async () => {
    const response = await login();
    expect(response.status).toBe(204);
    expect(response.text).toBe('');
    expect(response.headers['cache-control']).toBe('no-store');
    const [cookie] = response.headers['set-cookie'] as unknown as string[];
    const [pair, ...attributes] = (cookie as string).split('; ');
    expect(pair).toMatch(/^operator_session=[A-Za-z0-9_-]{43}$/);
    expect(attributes.sort()).toEqual(
      ['HttpOnly', 'Max-Age=28800', 'Path=/api', 'SameSite=Strict'].sort(),
    );
    expect(cookie).not.toContain(SECRET);
  });

  it('cada acesso recebe um token diferente', async () => {
    expect(await session()).not.toBe(await session());
  });

  for (const [name, body] of [
    ['errado', { secret: 'SENTINELA-tentativa' }],
    ['prefixo do correto', { secret: SECRET.slice(0, -1) }],
    ['vazio', { secret: '' }],
    ['ausente', {}],
    ['de outro tipo', { secret: [SECRET] }],
  ] as const) {
    it(`segredo ${name} → 401 INVALID_CREDENTIALS, sem cookie`, async () => {
      const response = await login(body);
      expect(response.status).toBe(401);
      expect(response.body).toEqual({ error: { code: 'INVALID_CREDENTIALS' } });
      expect(response.headers['set-cookie']).toBeUndefined();
    });
  }

  it('sem corpo → 401 INVALID_CREDENTIALS', async () => {
    const response = await call('post', '/api/operator/session');
    expect(response.status).toBe(401);
    expect(response.body).toEqual({ error: { code: 'INVALID_CREDENTIALS' } });
  });

  it('cookie válido dá acesso', async () => {
    const response = await call('get', '/api/operator/session', await session());
    expect(response.status).toBe(204);
  });

  for (const [method, path] of PROTECTED) {
    describe(`${method.toUpperCase()} ${path}`, () => {
      async function expectUnauthorized(cookie?: string) {
        const response = await call(method, path, cookie);
        expect(response.status).toBe(401);
        expect(response.body).toEqual({ error: { code: 'UNAUTHORIZED' } });
        expect(response.headers['cache-control']).toBe('no-store');
        expect(evolution.calls).toEqual([]);
        expect(storage.calls).toEqual([]);
      }

      it('sem cookie → 401 sem chamar a Evolution', async () => {
        await expectUnauthorized();
      });

      it('com token forjado → 401', async () => {
        await expectUnauthorized(`operator_session=${randomBytes(32).toString('base64url')}`);
        await expectUnauthorized('operator_session=');
      });

      it('com token expirado → 401', async () => {
        const cookie = await session();
        vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + EIGHT_HOURS + 1000 });
        await expectUnauthorized(cookie);
      });
    });
  }

  it('o token vale até completar 8 horas', async () => {
    const cookie = await session();
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + EIGHT_HOURS - 5000 });
    expect((await call('get', '/api/operator/session', cookie)).status).toBe(204);
  });

  for (const [method, path] of [
    ['post', '/api/operator/session'],
    ...PROTECTED.filter(([verb]) => verb !== 'get'),
  ] as const) {
    it(`${method.toUpperCase()} ${path} sem x-requested-with → 403`, async () => {
      const cookie = await session();
      for (const value of [undefined, 'outro']) {
        let pending = http()[method](path).set('cookie', cookie);
        if (value) pending = pending.set('x-requested-with', value);
        const response = await pending;
        expect(response.status).toBe(403);
        expect(response.body).toEqual({ error: { code: 'FORBIDDEN' } });
      }
      expect(evolution.calls).toEqual([]);
      // O acesso continua válido: a requisição recusada não teve efeito.
      expect((await call('get', '/api/operator/session', cookie)).status).toBe(204);
    });
  }

  it('corpo que não é JSON → 403', async () => {
    const response = await call('post', '/api/operator/session')
      .set('content-type', 'text/plain')
      .send(JSON.stringify({ secret: SECRET }));
    expect(response.status).toBe(403);
    expect(response.headers['set-cookie']).toBeUndefined();
  });

  it('sair invalida o token', async () => {
    const cookie = await session();
    const logout = await call('delete', '/api/operator/session', cookie);
    expect(logout.status).toBe(204);
    expect(String(logout.headers['set-cookie'])).toContain('Max-Age=0');
    expect((await call('get', '/api/operator/session', cookie)).status).toBe(401);
  });

  it('reiniciar o backend invalida o acesso', async () => {
    const cookie = await session();
    const other = await createApp(testEnv({ EVOLUTION_BASE_URL: evolution.url }), storage);
    await other.init();
    const response = await request(other.getHttpServer())
      .get('/api/operator/session')
      .set('cookie', cookie);
    expect(response.status).toBe(401);
    await other.close();
  });
});
