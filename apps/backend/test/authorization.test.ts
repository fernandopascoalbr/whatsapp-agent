import { randomBytes } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { AGENT_NOTICE_VERSION, CURRENT_ACCEPT_VERSION } from '../src/storage/index.js';
import { COMMON, HEADER, login, NAME_HEADER, PASSWORD, seedAccount, type Seed, signedIn } from './accounts.js';
import { captureOutput, type Capture } from './capture-output.js';
import { FakeEvolution } from './fake-evolution.js';
import { FakeStorage } from './fake-storage.js';
import { TEST_SECRETS, testEnv } from './test-env.js';

type Method = 'get' | 'post' | 'put' | 'delete';
/**
 * `webhook`: sem conta; o aviso é autenticado pela origem. `account`: toda conta ativa com senha
 * definitiva, somente sobre o que é dela.
 */
type Level = 'public' | 'webhook' | 'signed-in' | 'account' | 'administrator';

/** Todas as rotas do backend. Rota nova precisa entrar aqui, com o nível de acesso (SC-002). */
const ROUTES: readonly (readonly [Method, string, Level])[] = [
  ['get', '/api/health', 'public'],
  ['get', '/health/ready', 'public'],
  ['post', '/api/session', 'public'],
  ['post', '/webhooks/evolution', 'webhook'],
  ['get', '/api/session', 'signed-in'],
  ['delete', '/api/session', 'signed-in'],
  ['put', '/api/session/password', 'signed-in'],
  ['get', '/api/whatsapp/session', 'account'],
  ['post', '/api/whatsapp/session/pairing', 'account'],
  ['delete', '/api/whatsapp/session', 'account'],
  ['get', '/api/whatsapp/notices', 'account'],
  ['get', '/api/inbox', 'account'],
  ['post', '/api/inbox/accept', 'account'],
  ['put', '/api/inbox/retention', 'account'],
  ['delete', '/api/inbox/history', 'account'],
  ['get', '/api/inbox/conversations', 'account'],
  ['get', '/api/inbox/conversations/:id/messages', 'account'],
  ['post', '/api/inbox/conversations/:id/messages', 'account'],
  ['get', '/api/inbox/contacts', 'account'],
  ['put', '/api/inbox/contacts/:id/manual', 'account'],
  ['delete', '/api/inbox/contacts/:id/manual', 'account'],
  ['get', '/api/inbox/media', 'account'],
  ['get', '/api/inbox/images/:id', 'account'],
  ['get', '/api/agent', 'account'],
  ['put', '/api/agent', 'account'],
  ['post', '/api/agent/accept', 'account'],
  ['post', '/api/agent/resume', 'account'],
  ['get', '/api/agent/credentials', 'account'],
  ['put', '/api/agent/credentials/:provider', 'account'],
  ['delete', '/api/agent/credentials/:provider', 'account'],
  ['get', '/api/agent/drafts', 'account'],
  ['post', '/api/agent/drafts/:id/approve', 'account'],
  ['post', '/api/agent/drafts/:id/reject', 'account'],
  ['get', '/api/agent/runs', 'account'],
  ['get', '/api/accounts', 'administrator'],
  ['post', '/api/accounts', 'administrator'],
  ['put', '/api/accounts/status', 'administrator'],
  ['put', '/api/accounts/password', 'administrator'],
];

const PROTECTED = ROUTES.filter(([, , level]) => level !== 'public' && level !== 'webhook');
const ACCOUNT = ROUTES.filter(([, , level]) => level === 'account');
const ADMINISTRATOR = ROUTES.filter(([, , level]) => level === 'administrator');
const CHANGES = ROUTES.filter(([method, , level]) => method !== 'get' && level !== 'webhook');
const EIGHT_HOURS = 8 * 60 * 60 * 1000;

const title = (method: Method, path: string) => `${method.toUpperCase()} ${path}`;

/** Conta comum sobre a qual a gestão age. */
const TARGET = 'sentinela.alvo';

/** Corpo válido das rotas que exigem um, para os casos em que o pedido é aceito. */
const BODIES: Partial<Record<string, object>> = {
  'PUT /api/session/password': { currentPassword: PASSWORD, newPassword: 'SENTINELA-senha-nova' },
  'POST /api/inbox/accept': { version: CURRENT_ACCEPT_VERSION },
  'PUT /api/inbox/retention': { days: 30 },
  'DELETE /api/inbox/history': { confirm: true },
  'POST /api/inbox/conversations/:id/messages': { text: 'SENTINELA-resposta', key: '3f2b8c1e-6a4d-4b7e-9c10-0a1b2c3d4e5f' },
  'PUT /api/agent': {
    enabled: false,
    provider: 'anthropic',
    mode: 'approval',
    timezone: 'UTC',
    windows: Array.from({ length: 7 }, () => []),
  },
  'POST /api/agent/accept': { version: AGENT_NOTICE_VERSION },
  'PUT /api/agent/credentials/:provider': { token: 'SENTINELA-token-ia-0001' },
  'POST /api/accounts': { name: 'sentinela.nova', password: PASSWORD },
  'PUT /api/accounts/status': { name: TARGET, status: 'disabled' },
  'PUT /api/accounts/password': { name: TARGET, password: 'SENTINELA-senha-nova' },
};

/** Rotas registradas no roteador: o inventário real, que a tabela acima precisa cobrir. */
function inventory(app: NestExpressApplication): string[] {
  interface Layer {
    route?: { path: string; methods: Record<string, boolean> };
  }
  const express = app.getHttpAdapter().getInstance() as { router: { stack: Layer[] } };
  return express.router.stack.flatMap(({ route }) =>
    route ? Object.keys(route.methods).map((method) => `${method.toUpperCase()} ${route.path}`) : [],
  );
}

describe('autorização', () => {
  const evolution = new FakeEvolution(TEST_SECRETS.EVOLUTION_API_KEY);
  let storage: FakeStorage;
  let app: NestExpressApplication;
  let capture: Capture;

  beforeEach(async () => {
    await evolution.start();
    evolution.reset();
    storage = new FakeStorage();
    app = await createApp(
      testEnv({ EVOLUTION_BASE_URL: evolution.url, OPERATOR_SECRET: 'SENTINELA-operador-antigo' }),
      storage,
    );
    await app.init();
    capture = captureOutput();
  });

  afterEach(async () => {
    const output = capture.text();
    capture.restore();
    vi.useRealTimers();
    await app.close();
    await evolution.stop();
    expect(output).not.toMatch(/sentinela/i);
  });

  function call(method: Method, path: string, cookie?: string) {
    const pending = request(app.getHttpServer())[method](path).set(...HEADER);
    return cookie ? pending.set('cookie', cookie) : pending;
  }

  const enter = (seed: Seed = {}) => signedIn(app, storage, seed);

  async function expectAccepted(method: Method, path: string, cookie: string) {
    await seedAccount(storage, { name: TARGET, role: 'common' });
    // Item de um caminho que não existe para a conta: a recusa é da própria rota, depois da guarda.
    const item = path.includes(':');
    const concrete = path.replace(':id', '3f2b8c1e-6a4d-4b7e-9c10-0a1b2c3d4e5f');
    const response = await call(method, concrete, cookie).send(BODIES[title(method, path)]);
    // O envio recusa antes por vínculo não conectado (409), sem consultar a conversa.
    // `resume` sem pausa é 409 da própria rota (AGENT_NOT_READY).
    expect(item || path.endsWith('/resume') ? [404, 409] : [200, 201, 204]).toContain(response.status);
  }

  function expectNoEffect(accountCalls: string[]) {
    expect(evolution.calls).toEqual([]);
    expect(storage.calls).toEqual([]);
    expect(storage.accounts.calls).toEqual(accountCalls);
  }

  async function expectRefused(
    pending: request.Test,
    status: number,
    code: string,
    accountCalls: string[],
  ) {
    const response = await pending;
    expect(response.status).toBe(status);
    expect(response.body).toEqual({ error: { code } });
    expect(response.headers['cache-control']).toBe('no-store');
    expectNoEffect(accountCalls);
  }

  it('a tabela cobre exatamente as rotas do roteador', () => {
    const expected = ROUTES.map(([method, path]) => title(method, path));
    expect(inventory(app).sort()).toEqual(expected.sort());
  });

  for (const [method, path] of ROUTES.filter(([, , level]) => level === 'public')) {
    it(`${title(method, path)} dispensa login`, async () => {
      const response = await call(method, path);
      expect([401, 403]).not.toContain(response.status);
    });
  }

  it('o aviso exige o segredo dele, e não uma conta', async () => {
    const cookie = await enter();
    await expectRefused(call('post', '/webhooks/evolution', cookie), 401, 'UNAUTHORIZED', []);
  });

  for (const [method, path] of PROTECTED) {
    describe(title(method, path), () => {
      it('sem cookie → 401', async () => {
        await expectRefused(call(method, path), 401, 'UNAUTHORIZED', []);
      });

      it('com token inválido → 401; vazio, sem consultar', async () => {
        const forged = `account_session=${randomBytes(32).toString('base64url')}`;
        await expectRefused(call(method, path, forged), 401, 'UNAUTHORIZED', ['findAccess']);
        await expectRefused(call(method, path, 'account_session='), 401, 'UNAUTHORIZED', [
          'findAccess',
        ]);
      });

      it('com acesso expirado → 401', async () => {
        const cookie = await enter();
        vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + EIGHT_HOURS + 1000 });
        await expectRefused(call(method, path, cookie), 401, 'UNAUTHORIZED', ['findAccess']);
      });

      it('com acesso encerrado → 401', async () => {
        const cookie = await enter();
        expect((await call('delete', '/api/session', cookie)).status).toBe(204);
        storage.accounts.calls = [];
        await expectRefused(call(method, path, cookie), 401, 'UNAUTHORIZED', ['findAccess']);
      });

      it('sem armazenamento → 503', async () => {
        const cookie = await enter();
        storage.available = false;
        await expectRefused(call(method, path, cookie), 503, 'STORAGE_UNAVAILABLE', ['findAccess']);
      });
    });
  }

  describe('nome da conta da tela (US2.7)', () => {
    const SCREEN = PROTECTED.filter(([method, path]) => title(method, path) !== 'GET /api/session');

    it('GET /api/session dispensa o nome, e o devolve', async () => {
      const cookie = await enter();
      const response = await call('get', '/api/session', cookie).unset(NAME_HEADER);
      expect(response.status).toBe(200);
    });

    for (const [method, path] of SCREEN) {
      it(`${title(method, path)} sem o nome, ou com outro → 409 ACCOUNT_CHANGED, sem efeito`, async () => {
        const cookie = await enter({ role: 'administrator' });
        const absent = call(method, path, cookie).unset(NAME_HEADER).send(BODIES[title(method, path)]);
        await expectRefused(absent, 409, 'ACCOUNT_CHANGED', ['findAccess']);
        for (const other of ['outra.conta', COMMON.toUpperCase(), '']) {
          const wrong = call(method, path, cookie)
            .set(NAME_HEADER, other)
            .send(BODIES[title(method, path)]);
          storage.accounts.calls = [];
          await expectRefused(wrong, 409, 'ACCOUNT_CHANGED', ['findAccess']);
        }
      });

      it(`${title(method, path)}: a recusa do nome vem antes da senha provisória e do papel`, async () => {
        const cookie = await enter({ role: 'common', mustChangePassword: true });
        const wrong = call(method, path, cookie).set(NAME_HEADER, 'outra.conta');
        await expectRefused(wrong, 409, 'ACCOUNT_CHANGED', ['findAccess']);
      });

      it(`${title(method, path)}: sem acesso, a recusa continua 401`, async () => {
        const wrong = call(method, path).set(NAME_HEADER, 'outra.conta');
        await expectRefused(wrong, 401, 'UNAUTHORIZED', []);
      });
    }
  });

  for (const [method, path] of ADMINISTRATOR) {
    describe(`${title(method, path)}: papel`, () => {
      it('conta comum → 403 FORBIDDEN, sem efeito', async () => {
        const cookie = await enter({ role: 'common' });
        await expectRefused(call(method, path, cookie), 403, 'FORBIDDEN', ['findAccess']);
      });

      it('senha provisória → 403 PASSWORD_CHANGE_REQUIRED', async () => {
        const cookie = await enter({ role: 'common', mustChangePassword: true });
        await expectRefused(call(method, path, cookie), 403, 'PASSWORD_CHANGE_REQUIRED', [
          'findAccess',
        ]);
      });

      it('administrador é aceito', async () => {
        await expectAccepted(method, path, await enter());
      });
    });
  }

  for (const [method, path] of ACCOUNT) {
    describe(`${title(method, path)}: conta`, () => {
      for (const role of ['common', 'administrator'] as const) {
        it(`${role} com senha definitiva é aceita`, async () => {
          await expectAccepted(method, path, await enter({ role }));
        });

        it(`${role} com senha provisória → 403 PASSWORD_CHANGE_REQUIRED, sem efeito`, async () => {
          const cookie = await enter({ role, mustChangePassword: true });
          await expectRefused(call(method, path, cookie), 403, 'PASSWORD_CHANGE_REQUIRED', [
            'findAccess',
          ]);
        });
      }
    });
  }

  for (const [method, path] of ROUTES.filter(([, , level]) => level === 'signed-in')) {
    it(`${title(method, path)} aceita qualquer conta, inclusive com senha provisória`, async () => {
      const cookie = await enter({ role: 'common', mustChangePassword: true });
      await expectAccepted(method, path, cookie);
    });
  }

  describe('pedidos de outro site (US2.7)', () => {
    for (const [method, path] of CHANGES) {
      it(`${title(method, path)} sem o cabeçalho próprio, ou sem JSON → 403`, async () => {
        const cookie = await enter();
        const server = () => request(app.getHttpServer());
        for (const value of [undefined, 'outro']) {
          const pending = server()[method](path).set('cookie', cookie);
          if (value) pending.set('x-requested-with', value);
          await expectRefused(pending, 403, 'FORBIDDEN', []);
        }
        const form = call(method, path, cookie)
          .set('content-type', 'text/plain')
          .send(JSON.stringify({ name: COMMON, password: PASSWORD }));
        await expectRefused(form, 403, 'FORBIDDEN', []);
        // O acesso continua válido: o pedido recusado não teve efeito.
        expect((await call('get', '/api/session', cookie)).status).toBe(200);
      });
    }
  });

  describe('fim do acesso de operador (US2.6)', () => {
    it('o segredo antigo não é credencial', async () => {
      await seedAccount(storage);
      const secret = 'SENTINELA-operador-antigo';
      expect((await login(app, { secret })).status).toBe(400);
      const asPassword = await login(app, { name: 'operator', password: secret });
      expect(asPassword.status).toBe(401);
      expect(asPassword.headers['set-cookie']).toBeUndefined();
    });

    it('o cookie antigo não dá acesso, nem com um token válido', async () => {
      const cookie = await enter();
      const old = cookie.replace('account_session', 'operator_session');
      await expectRefused(call('get', '/api/whatsapp/session', old), 401, 'UNAUTHORIZED', []);
    });

    for (const [method, path] of [
      ['get', '/health/live'],
      ['get', '/api/operator/session'],
      ['post', '/api/operator/session'],
      ['delete', '/api/operator/session'],
    ] as const) {
      it(`${title(method, path)} não existe`, async () => {
        const response = await call(method, path, await enter());
        expect(response.status).toBe(404);
      });
    }
  });
});
