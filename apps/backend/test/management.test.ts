// Gestão de contas pelo administrador (US4, US2.5; contracts/http-api.md, /api/accounts).
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { StorageUnavailableError } from '../src/storage/storage.js';
import { ADMIN, COMMON, HEADER, login, PASSWORD, seedAccount, signedIn, signIn } from './accounts.js';
import { captureOutput, type Capture } from './capture-output.js';
import { FakeStorage } from './fake-storage.js';
import { testEnv } from './test-env.js';

const TARGET = 'Sentinela.Alvo';
const PROVISIONAL = 'SENTINELA-senha-provisoria';
const RESET = 'SENTINELA-senha-redefinida';
const WRONG = 'SENTINELA-senha-errada';

/** Operações protegidas, para provar que um acesso encerrado não vale em nenhuma (SC-006). */
const OPERATIONS = [
  ['get', '/api/session'],
  ['delete', '/api/session'],
  ['put', '/api/session/password'],
  ['get', '/api/whatsapp/session'],
  ['post', '/api/whatsapp/session/pairing'],
  ['delete', '/api/whatsapp/session'],
  ['get', '/api/whatsapp/notices'],
  ['get', '/api/accounts'],
  ['post', '/api/accounts'],
  ['put', '/api/accounts/status'],
  ['put', '/api/accounts/password'],
] as const;

describe('gestão de contas', () => {
  let storage: FakeStorage;
  let app: NestExpressApplication;
  let capture: Capture;
  let administrator: string;

  beforeEach(async () => {
    storage = new FakeStorage();
    // Nada responde na porta 1: a gestão não depende da integração de WhatsApp.
    app = await createApp(testEnv({ EVOLUTION_BASE_URL: 'http://127.0.0.1:1' }), storage);
    await app.init();
    capture = captureOutput();
    administrator = await signedIn(app, storage);
  });

  afterEach(async () => {
    const output = capture.text();
    capture.restore();
    vi.restoreAllMocks();
    await app.close();
    expect(output).not.toMatch(/sentinela|scrypt/i);
  });

  function send(method: 'post' | 'put', path: string, body: object, cookie = administrator) {
    const server = request(app.getHttpServer());
    return server[method](path)
      .set(...HEADER)
      .set('cookie', cookie)
      .send(body);
  }

  const create = (name: unknown = TARGET, password: unknown = PROVISIONAL) =>
    send('post', '/api/accounts', { name, password });
  const status = (value: unknown, name: unknown = TARGET) =>
    send('put', '/api/accounts/status', { name, status: value });
  const reset = (password: unknown = RESET, name: unknown = TARGET) =>
    send('put', '/api/accounts/password', { name, password });
  const list = () => request(app.getHttpServer()).get('/api/accounts').set('cookie', administrator);
  const current = (cookie: string) =>
    request(app.getHttpServer()).get('/api/session').set('cookie', cookie);

  const named = (name: string) =>
    storage.accounts.accounts.find((account) => account.name === name)!;

  async function expectError(pending: request.Test, code: number, error: string) {
    const response = await pending;
    expect(response.status).toBe(code);
    expect(response.body).toEqual({ error: { code: error } });
  }

  const target = (changes: { active?: boolean } = {}) =>
    seedAccount(storage, { name: TARGET, password: PROVISIONAL, role: 'common', ...changes });

  async function expectNoAccess(cookies: readonly string[]) {
    for (const cookie of cookies) {
      for (const [method, path] of OPERATIONS) {
        const server = request(app.getHttpServer());
        const response = await server[method](path)
          .set(...HEADER)
          .set('cookie', cookie);
        expect(`${method} ${path} ${response.status}`).toBe(`${method} ${path} 401`);
      }
    }
  }

  it('US4.1: cria conta comum ativa, com senha provisória', async () => {
    const response = await create();
    expect(response.status).toBe(201);
    expect(response.text).toBe('');
    expect(named(TARGET)).toMatchObject({ role: 'common', active: true, mustChangePassword: true });
    expect(named(TARGET).passwordHash).not.toContain(PROVISIONAL);

    const entered = await login(app, { name: TARGET.toLowerCase(), password: PROVISIONAL });
    expect(entered.body).toEqual({ name: TARGET, role: 'common', passwordChangeRequired: true });
  });

  it('a lista traz somente nome, papel, estado e data de criação, em ordem de criação', async () => {
    await create();
    await status('disabled');
    const response = await list();
    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      accounts: [
        { name: ADMIN, role: 'administrator', status: 'active', createdAt: named(ADMIN).createdAt.toISOString() },
        { name: TARGET, role: 'common', status: 'disabled', createdAt: named(TARGET).createdAt.toISOString() },
      ],
    });
    expect(Object.keys(response.body.accounts[1])).toEqual(['name', 'role', 'status', 'createdAt']);
  });

  describe('criação recusada', () => {
    for (const [label, name, password, code] of [
      ['sem nome', undefined, PROVISIONAL, 'NAME_INVALID'],
      ['nome curto', 'ab', PROVISIONAL, 'NAME_INVALID'],
      ['nome com espaço', 'com espaco', PROVISIONAL, 'NAME_INVALID'],
      ['sem senha', TARGET, undefined, 'PASSWORD_LENGTH'],
      ['senha curta', TARGET, 'curta', 'PASSWORD_LENGTH'],
      ['senha igual ao nome', TARGET, TARGET.toUpperCase(), 'PASSWORD_EQUALS_NAME'],
    ] as const) {
      it(`${label} → ${code}, sem conta`, async () => {
        await expectError(send('post', '/api/accounts', { name, password }), 400, code);
        expect(storage.accounts.accounts).toHaveLength(1);
      });
    }

    it('US4.2: nome em uso, com outras maiúsculas ou em conta desativada', async () => {
      await target({ active: false });
      for (const name of [TARGET, TARGET.toUpperCase(), ADMIN.toUpperCase()]) {
        await expectError(create(name), 409, 'NAME_IN_USE');
      }
      expect(storage.accounts.accounts).toHaveLength(2);
    });

    it('criações simultâneas do mesmo nome: apenas uma conta', async () => {
      const responses = await Promise.all([create(), create(TARGET.toUpperCase())]);
      expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
      expect(storage.accounts.accounts).toHaveLength(2);
    });

    it('o papel pedido é ignorado: não há segundo administrador', async () => {
      const body = { name: TARGET, password: PROVISIONAL, role: 'administrator' };
      expect((await send('post', '/api/accounts', body)).status).toBe(201);
      expect(named(TARGET).role).toBe('common');
    });
  });

  it('US4.3 e SC-006: desativar encerra os acessos e nega novos logins', async () => {
    await target();
    const cookies = [await signIn(app, TARGET, PROVISIONAL), await signIn(app, TARGET, PROVISIONAL)];

    const response = await status('disabled', TARGET.toUpperCase());
    expect(response.status).toBe(204);
    expect((await status('disabled')).status).toBe(204);

    await expectNoAccess(cookies);
    await expectError(login(app, { name: TARGET, password: PROVISIONAL }), 401, 'INVALID_CREDENTIALS');
    expect((await current(administrator)).status).toBe(200);
  });

  it('US4.4: reativada, entra com a senha que tinha e o acesso encerrado não volta', async () => {
    await target();
    const before = await signIn(app, TARGET, PROVISIONAL);
    await status('disabled');
    expect((await status('active')).status).toBe(204);
    expect((await status('active')).status).toBe(204);

    expect((await current(before)).status).toBe(401);
    expect((await current(await signIn(app, TARGET, PROVISIONAL))).status).toBe(200);
  });

  it('US4.5 e SC-006: nova senha provisória encerra acessos, remove o bloqueio e exige troca', async () => {
    await target();
    const cookies = [await signIn(app, TARGET, PROVISIONAL), await signIn(app, TARGET, PROVISIONAL)];
    for (let n = 0; n < 5; n += 1) await login(app, { name: TARGET, password: WRONG });
    await expectError(login(app, { name: TARGET, password: PROVISIONAL }), 429, 'TRY_LATER');

    const response = await reset(RESET, TARGET.toUpperCase());
    expect(response.status).toBe(204);

    expect(storage.accounts.attempts.size).toBe(0);
    await expectNoAccess(cookies);
    await expectError(login(app, { name: TARGET, password: PROVISIONAL }), 401, 'INVALID_CREDENTIALS');
    const entered = await login(app, { name: TARGET, password: RESET });
    expect(entered.body.passwordChangeRequired).toBe(true);
    expect((await current(administrator)).status).toBe(200);
  });

  it('US4.5: redefinir uma conta desativada a mantém desativada', async () => {
    await target({ active: false });
    expect((await reset()).status).toBe(204);
    expect(named(TARGET)).toMatchObject({ active: false, mustChangePassword: true });
    await expectError(login(app, { name: TARGET, password: RESET }), 401, 'INVALID_CREDENTIALS');
    await status('active');
    expect((await login(app, { name: TARGET, password: RESET })).status).toBe(200);
  });

  it('a nova senha provisória segue as regras de senha', async () => {
    await target();
    const hash = named(TARGET).passwordHash;
    await expectError(reset('curta'), 400, 'PASSWORD_LENGTH');
    await expectError(reset(TARGET.toLowerCase()), 400, 'PASSWORD_EQUALS_NAME');
    expect(named(TARGET).passwordHash).toBe(hash);
  });

  it('US4.6: o administrador não pode ser desativado nem redefinido por aqui', async () => {
    const hash = named(ADMIN).passwordHash;
    for (const value of ['disabled', 'active']) {
      await expectError(status(value, ADMIN.toUpperCase()), 403, 'ADMINISTRATOR_PROTECTED');
    }
    await expectError(reset(RESET, ADMIN), 403, 'ADMINISTRATOR_PROTECTED');
    expect(named(ADMIN)).toMatchObject({ active: true, mustChangePassword: false, passwordHash: hash });
    expect((await current(administrator)).status).toBe(200);
  });

  describe('alvo inválido', () => {
    it('conta inexistente → 404; nome impossível nem é procurado', async () => {
      await expectError(status('disabled', 'sentinela.ausente'), 404, 'NOT_FOUND');
      await expectError(reset(RESET, 'sentinela.ausente'), 404, 'NOT_FOUND');
      storage.accounts.calls = [];
      await expectError(status('disabled', 'a\u0000b'), 404, 'NOT_FOUND');
      await expectError(reset(RESET, 'a'.repeat(1000)), 404, 'NOT_FOUND');
      expect(storage.accounts.calls).toEqual(['findAccess', 'findAccess']);
    });

    it('sem nome ou com estado desconhecido → 400', async () => {
      await target();
      await expectError(send('put', '/api/accounts/status', { status: 'disabled' }), 400, 'BAD_REQUEST');
      await expectError(status('removed'), 400, 'BAD_REQUEST');
      await expectError(status(undefined), 400, 'BAD_REQUEST');
      await expectError(reset(RESET, 7), 400, 'BAD_REQUEST');
      expect(named(TARGET).active).toBe(true);
    });

    it('o nome vai somente no corpo: não há rota com nome na URL', async () => {
      await target();
      const response = await send('put', `/api/accounts/${TARGET}/status`, { status: 'disabled' });
      expect(response.status).toBe(404);
      expect(named(TARGET).active).toBe(true);
    });
  });

  it('US2.5: conta comum recebe a mesma recusa para conta existente ou não, sem procurar', async () => {
    await target();
    const common = await signedIn(app, storage, { role: 'common', name: COMMON });
    for (const name of [TARGET, ADMIN, 'sentinela.ausente']) {
      for (const [method, path] of [
        ['post', '/api/accounts'],
        ['put', '/api/accounts/status'],
        ['put', '/api/accounts/password'],
      ] as const) {
        storage.accounts.calls = [];
        const body = { name, password: PASSWORD, status: 'disabled' };
        await expectError(send(method, path, body, common), 403, 'FORBIDDEN');
        expect(storage.accounts.calls).toEqual(['findAccess']);
      }
    }
    expect(storage.accounts.accounts).toHaveLength(3);
    expect(named(TARGET).active).toBe(true);
  });

  describe('sem armazenamento → 503', () => {
    for (const [operation, attempt] of [
      ['list', () => list()],
      ['create', () => create()],
      ['setActive', () => status('disabled')],
      ['replacePassword', () => reset()],
    ] as const) {
      it(`falha em ${operation}`, async () => {
        if (operation === 'setActive' || operation === 'replacePassword') await target();
        vi.spyOn(storage.accounts, operation).mockRejectedValue(new StorageUnavailableError());
        await expectError(attempt(), 503, 'STORAGE_UNAVAILABLE');
      });
    }
  });
});
