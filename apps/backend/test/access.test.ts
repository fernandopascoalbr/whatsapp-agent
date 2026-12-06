import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { digest } from '../src/shared/secrets.js';
import { ADMIN, COMMON, HEADER, login, PASSWORD, seedAccount, signIn } from './accounts.js';
import { captureOutput, type Capture } from './capture-output.js';
import { FakeStorage } from './fake-storage.js';
import { testEnv } from './test-env.js';

const EIGHT_HOURS = 8 * 60 * 60 * 1000;
const FIFTEEN_MINUTES = 15 * 60 * 1000;
const WRONG = 'SENTINELA-senha-errada';

describe('acesso por conta', () => {
  let storage: FakeStorage;
  let app: NestExpressApplication;
  let capture: Capture;
  const tokens: string[] = [];

  beforeEach(async () => {
    storage = new FakeStorage();
    app = await createApp(testEnv(), storage);
    await app.init();
    capture = captureOutput();
  });

  afterEach(async () => {
    const output = capture.text();
    capture.restore();
    vi.useRealTimers();
    vi.restoreAllMocks();
    await app.close();
    expect(output).not.toMatch(/sentinela|scrypt/i);
    for (const token of tokens) expect(output).not.toContain(token);
  });

  const tokenOf = (cookie: string) => {
    const token = cookie.split('=')[1] as string;
    tokens.push(token);
    return token;
  };

  async function session(name = ADMIN, password = PASSWORD) {
    const cookie = await signIn(app, name, password);
    tokenOf(cookie);
    return cookie;
  }

  const current = (cookie?: string) => {
    const pending = request(app.getHttpServer()).get('/api/session');
    return cookie ? pending.set('cookie', cookie) : pending;
  };

  const logout = (cookie: string) =>
    request(app.getHttpServer())
      .delete('/api/session')
      .set(...HEADER)
      .set('cookie', cookie);

  function expectRefused(response: request.Response, status: number, code: string) {
    expect(response.status).toBe(status);
    expect(response.body).toEqual({ error: { code } });
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(response.headers['cache-control']).toBe('no-store');
  }

  /** Senhas conferidas: cada conferência procura a conta uma vez. */
  const checked = () => storage.accounts.calls.filter((call) => call === 'findByName').length;

  async function fail(times: number, name = ADMIN) {
    for (let attempt = 0; attempt < times; attempt += 1) {
      expectRefused(await login(app, { name, password: WRONG }), 401, 'INVALID_CREDENTIALS');
    }
  }

  const later = (ms: number) => vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + ms });

  describe('entrar (US1.5)', () => {
    for (const [role, name] of [
      ['administrator', ADMIN],
      ['common', COMMON],
    ] as const) {
      it(`conta ${role}: nome, papel e cookie restrito, nada mais`, async () => {
        await seedAccount(storage, { role });
        const response = await login(app, { name: name.toUpperCase(), password: PASSWORD });
        expect(response.status).toBe(200);
        const expected = { name, role, passwordChangeRequired: false };
        expect(response.body).toEqual(expected);
        expect(response.headers['cache-control']).toBe('no-store');

        const [cookie] = response.headers['set-cookie'] as unknown as string[];
        const [pair, ...attributes] = (cookie as string).split('; ');
        expect(pair).toMatch(/^account_session=[A-Za-z0-9_-]{43}$/);
        expect(attributes.sort()).toEqual(
          ['HttpOnly', 'Max-Age=28800', 'Path=/api', 'SameSite=Strict'].sort(),
        );
        // O armazenamento guarda o hash do token, nunca o token.
        const token = tokenOf(pair as string);
        expect([...storage.accounts.accesses.keys()]).toEqual([digest(token).toString('hex')]);

        const consulted = await current(pair);
        expect(consulted.status).toBe(200);
        expect(consulted.body).toEqual(expected);
        expect(consulted.headers['cache-control']).toBe('no-store');
      });
    }

    it('senha provisória é informada, e a conta consulta e sai', async () => {
      await seedAccount(storage, { role: 'common', mustChangePassword: true });
      const cookie = await session(COMMON);
      expect((await current(cookie)).body).toEqual({
        name: COMMON,
        role: 'common',
        passwordChangeRequired: true,
      });
      expect((await logout(cookie)).status).toBe(204);
    });
  });

  describe('recusa indistinta (US1.6)', () => {
    for (const [name, body] of [
      ['nome inexistente', { name: 'sentinela.ninguem', password: PASSWORD }],
      ['senha errada', { name: ADMIN, password: WRONG }],
      ['conta desativada', { name: COMMON, password: PASSWORD }],
    ] as const) {
      it(`${name} → 401 INVALID_CREDENTIALS, pelo mesmo caminho`, async () => {
        await seedAccount(storage);
        await seedAccount(storage, { role: 'common', active: false });
        expectRefused(await login(app, body), 401, 'INVALID_CREDENTIALS');
        expect(storage.accounts.calls).toEqual(['updateAttempts', 'findByName', 'updateAttempts']);
        expect(storage.accounts.accesses.size).toBe(0);
      });
    }
  });

  describe('campos ausentes, vazios ou longos', () => {
    for (const [name, body] of [
      ['sem corpo', undefined],
      ['corpo vazio', {}],
      ['sem senha', { name: ADMIN }],
      ['sem nome', { password: PASSWORD }],
      ['nome vazio', { name: '', password: PASSWORD }],
      ['senha vazia', { name: ADMIN, password: '' }],
      ['nome longo', { name: 'a'.repeat(33), password: PASSWORD }],
      ['senha longa', { name: ADMIN, password: 'a'.repeat(129) }],
      ['nome de outro tipo', { name: [ADMIN], password: PASSWORD }],
      ['senha de outro tipo', { name: ADMIN, password: 1 }],
    ] as const) {
      it(`${name} → 400, sem conferir nem contar`, async () => {
        await seedAccount(storage);
        expectRefused(await login(app, body), 400, 'BAD_REQUEST');
        expect(storage.accounts.calls).toEqual([]);
      });
    }
  });

  describe('limite de tentativas (US1.7)', () => {
    for (const [label, name] of [
      ['existente', ADMIN],
      ['inexistente', 'sentinela.ninguem'],
    ] as const) {
      it(`nome ${label}: depois de 5 falhas, 429 sem conferir, mesmo com a senha certa`, async () => {
        await seedAccount(storage);
        await fail(5, name);
        storage.accounts.calls = [];
        for (const typed of [name, name.toUpperCase()]) {
          expectRefused(await login(app, { name: typed, password: PASSWORD }), 429, 'TRY_LATER');
        }
        expect(checked()).toBe(0);
      });
    }

    it('as tentativas no bloqueio não o prolongam; passado o prazo, a senha certa entra', async () => {
      await seedAccount(storage);
      await fail(5);
      const lockedAt = Date.now();
      later(FIFTEEN_MINUTES - 5000);
      expectRefused(await login(app, { name: ADMIN, password: PASSWORD }), 429, 'TRY_LATER');
      vi.setSystemTime(lockedAt + FIFTEEN_MINUTES + 1000);
      await session();
    });

    it('um login bem-sucedido zera a contagem', async () => {
      await seedAccount(storage);
      await fail(4);
      await session();
      await fail(4);
      await session();
    });

    it('20 tentativas erradas ao mesmo tempo: no máximo 5 são conferidas', async () => {
      await seedAccount(storage);
      const responses = await Promise.all(
        Array.from({ length: 20 }, () => login(app, { name: ADMIN, password: WRONG })),
      );
      const statuses = responses.map((response) => response.status).sort();
      expect(statuses).toEqual([...Array(5).fill(401), ...Array(15).fill(429)]);
      expect(checked()).toBe(5);
    });
  });

  describe('sair e expirar (US1.8)', () => {
    it('sair encerra só o acesso atual e apaga o cookie', async () => {
      await seedAccount(storage);
      const first = await session();
      const second = await session();
      expect(first).not.toBe(second);
      const response = await logout(first);
      expect(response.status).toBe(204);
      expect(String(response.headers['set-cookie'])).toMatch(/^account_session=;.*Max-Age=0/);
      expectRefused(await current(first), 401, 'UNAUTHORIZED');
      expect((await current(second)).status).toBe(200);
      expect(storage.accounts.accesses.size).toBe(1);
    });

    it('o acesso vale até completar 8 horas, sem renovação', async () => {
      await seedAccount(storage);
      const cookie = await session();
      const openedAt = Date.now();
      later(EIGHT_HOURS - 5000);
      expect((await current(cookie)).status).toBe(200);
      vi.setSystemTime(openedAt + EIGHT_HOURS + 1000);
      expectRefused(await current(cookie), 401, 'UNAUTHORIZED');
    });

    it('o acesso sobrevive ao reinício do backend, porque está no armazenamento', async () => {
      await seedAccount(storage);
      const cookie = await session();
      const other = await createApp(testEnv(), storage);
      await other.init();
      expect((await request(other.getHttpServer()).get('/api/session').set('cookie', cookie)).status)
        .toBe(200);
      await other.close();
    });
  });

  describe('sem armazenamento', () => {
    for (const [label, body] of [
      ['senha certa', { name: ADMIN, password: PASSWORD }],
      ['senha errada', { name: ADMIN, password: WRONG }],
      ['nome inexistente', { name: 'sentinela.ninguem', password: WRONG }],
    ] as const) {
      it(`login com ${label} → 503, nunca 401`, async () => {
        await seedAccount(storage);
        storage.available = false;
        expectRefused(await login(app, body), 503, 'STORAGE_UNAVAILABLE');
      });
    }

    it('consulta e saída com cookie → 503; sem cookie → 401', async () => {
      await seedAccount(storage);
      const cookie = await session();
      storage.available = false;
      expectRefused(await current(cookie), 503, 'STORAGE_UNAVAILABLE');
      expectRefused(await logout(cookie), 503, 'STORAGE_UNAVAILABLE');
      expectRefused(await current(), 401, 'UNAUTHORIZED');
    });

    for (const password of [PASSWORD, WRONG]) {
      it(`queda durante a conferência → 503, sem o resultado da senha (${password === WRONG ? 'errada' : 'certa'})`, async () => {
        await seedAccount(storage);
        const find = storage.accounts.findByName.bind(storage.accounts);
        vi.spyOn(storage.accounts, 'findByName').mockImplementation(async (name) => {
          const account = await find(name);
          storage.available = false;
          return account;
        });
        expectRefused(await login(app, { name: ADMIN, password }), 503, 'STORAGE_UNAVAILABLE');
        expect(storage.accounts.accesses.size).toBe(0);
      });
    }
  });

  describe('alteração simultânea à conferência', () => {
    for (const [label, change] of [
      ['conta desativada', { active: false }],
      ['senha trocada', { passwordHash: 'outro' }],
    ] as const) {
      it(`${label}: o login é recusado e nenhum acesso é aberto`, async () => {
        const account = await seedAccount(storage, { role: 'common' });
        const find = storage.accounts.findByName.bind(storage.accounts);
        vi.spyOn(storage.accounts, 'findByName').mockImplementation(async (name) => {
          const found = await find(name);
          Object.assign(account, change);
          return found;
        });
        const response = await login(app, { name: COMMON, password: PASSWORD });
        expectRefused(response, 401, 'INVALID_CREDENTIALS');
        expect(storage.accounts.accesses.size).toBe(0);
      });
    }
  });

  describe('alteração durante a conferência da senha atual (US4.6)', () => {
    for (const [label, end] of [
      ['saída', () => storage.accounts.accesses.clear()],
      [
        'expiração',
        () => {
          for (const access of storage.accounts.accesses.values()) access.expiresAt = new Date(0);
        },
      ],
    ] as const) {
      it(`${label}: a troca recebe 401 e a senha é mantida`, async () => {
        const account = await seedAccount(storage, { role: 'common' });
        const hash = account.passwordHash;
        const cookie = await session(COMMON);
        const find = storage.accounts.findByName.bind(storage.accounts);
        vi.spyOn(storage.accounts, 'findByName').mockImplementation(async (name) => {
          const found = await find(name);
          end();
          return found;
        });
        const response = await request(app.getHttpServer())
          .put('/api/session/password')
          .set(...HEADER)
          .set('cookie', cookie)
          .send({ currentPassword: PASSWORD, newPassword: 'SENTINELA-senha-nova' });
        expectRefused(response, 401, 'UNAUTHORIZED');
        expect(account.passwordHash).toBe(hash);
      });
    }
  });
});
