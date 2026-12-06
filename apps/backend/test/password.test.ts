// Troca da própria senha (US5; contracts/http-api.md, PUT /api/session/password).
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { StorageUnavailableError } from '../src/storage/storage.js';
import { COMMON, HEADER, login, PASSWORD, seedAccount, type Seed, signIn } from './accounts.js';
import { captureOutput, type Capture } from './capture-output.js';
import { FakeStorage } from './fake-storage.js';
import { testEnv } from './test-env.js';

const NEW = 'SENTINELA-senha-nova';
const WRONG = 'SENTINELA-senha-errada';
const FIFTEEN_MINUTES = 15 * 60 * 1000;

describe('troca da própria senha', () => {
  let storage: FakeStorage;
  let app: NestExpressApplication;
  let capture: Capture;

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
  });

  async function enter(seed: Seed = {}) {
    await seedAccount(storage, { role: 'common', ...seed });
    return signIn(app, COMMON);
  }

  const change = (cookie: string, body: object) =>
    request(app.getHttpServer())
      .put('/api/session/password')
      .set(...HEADER)
      .set('cookie', cookie)
      .send(body);

  const swap = (cookie: string, currentPassword = PASSWORD, newPassword = NEW) =>
    change(cookie, { currentPassword, newPassword });

  const current = (cookie: string) =>
    request(app.getHttpServer()).get('/api/session').set('cookie', cookie);

  const loginStatus = async (password: string) =>
    (await login(app, { name: COMMON, password })).status;

  const stored = () => storage.accounts.accounts[0]!;
  const attempts = () => [...storage.accounts.attempts.values()];

  async function expectNothingChanged(hash: string, cookie: string) {
    expect(stored().passwordHash).toBe(hash);
    expect((await current(cookie)).status).toBe(200);
  }

  it('US5.1: com senha provisória, só troca ou sai; depois da troca o resto é liberado', async () => {
    const cookie = await enter({ mustChangePassword: true });
    const notices = () =>
      request(app.getHttpServer()).get('/api/whatsapp/notices').set('cookie', cookie);
    expect((await notices()).body).toEqual({ error: { code: 'PASSWORD_CHANGE_REQUIRED' } });
    expect((await current(cookie)).body.passwordChangeRequired).toBe(true);

    const response = await swap(cookie);
    expect(response.status).toBe(204);
    expect(response.text).toBe('');
    expect((await current(cookie)).body.passwordChangeRequired).toBe(false);
    expect((await notices()).status).toBe(200);
    // Conta comum continua sem acesso à área do administrador, agora pelo papel.
    const accounts = await request(app.getHttpServer()).get('/api/accounts').set('cookie', cookie);
    expect(accounts.body).toEqual({ error: { code: 'FORBIDDEN' } });
  });

  it('US5.2: a nova vale, o acesso em uso continua e os demais da conta terminam', async () => {
    const cookie = await enter();
    const other = await signIn(app, COMMON);
    await seedAccount(storage);
    const administrator = await signIn(app);

    expect((await swap(cookie)).status).toBe(204);

    expect((await current(cookie)).status).toBe(200);
    expect((await current(other)).status).toBe(401);
    expect((await current(administrator)).status).toBe(200);
    expect(await loginStatus(PASSWORD)).toBe(401);
    expect(await loginStatus(NEW)).toBe(200);
    expect(stored().passwordHash).not.toContain(NEW);
  });

  describe('US5.3: recusas, na ordem do contrato, sem mudar nada', () => {
    for (const [label, body, code] of [
      ['sem a senha atual', { newPassword: NEW }, 'BAD_REQUEST'],
      ['senha atual vazia', { currentPassword: '', newPassword: NEW }, 'BAD_REQUEST'],
      ['senha atual longa demais', { currentPassword: 'a'.repeat(129), newPassword: NEW }, 'BAD_REQUEST'],
      ['sem a nova', { currentPassword: WRONG }, 'PASSWORD_LENGTH'],
      ['nova curta', { currentPassword: WRONG, newPassword: 'curta' }, 'PASSWORD_LENGTH'],
      ['nova longa', { currentPassword: WRONG, newPassword: 'a'.repeat(129) }, 'PASSWORD_LENGTH'],
      ['nova curta e igual à atual', { currentPassword: 'curta', newPassword: 'curta' }, 'PASSWORD_LENGTH'],
      [
        'nova igual ao nome',
        { currentPassword: WRONG, newPassword: COMMON.toUpperCase() },
        'PASSWORD_EQUALS_NAME',
      ],
      [
        'nova igual ao nome e à atual',
        { currentPassword: COMMON, newPassword: COMMON },
        'PASSWORD_EQUALS_NAME',
      ],
      ['nova igual à atual informada', { currentPassword: WRONG, newPassword: WRONG }, 'PASSWORD_UNCHANGED'],
    ] as const) {
      it(`${label} → ${code}, sem conferir nem contar tentativa`, async () => {
        const cookie = await enter();
        const hash = stored().passwordHash;
        storage.accounts.calls = [];
        const response = await change(cookie, body);
        expect(response.status).toBe(400);
        expect(response.body).toEqual({ error: { code } });
        expect(storage.accounts.calls).toEqual(['findAccess']);
        await expectNothingChanged(hash, cookie);
      });
    }

    it('senha atual errada → CURRENT_PASSWORD_INCORRECT e conta no limite do nome', async () => {
      const cookie = await enter();
      const hash = stored().passwordHash;
      const response = await swap(cookie, WRONG);
      expect(response.status).toBe(400);
      expect(response.body).toEqual({ error: { code: 'CURRENT_PASSWORD_INCORRECT' } });
      expect(attempts()[0]?.failedAt).toHaveLength(1);
      await expectNothingChanged(hash, cookie);
    });

    it('a quinta falha, somadas às do login, encerra só o acesso que a cometeu', async () => {
      const cookie = await enter();
      const other = await signIn(app, COMMON);
      const hash = stored().passwordHash;
      for (let n = 0; n < 2; n += 1) expect(await loginStatus(WRONG)).toBe(401);
      for (let n = 0; n < 2; n += 1) expect((await swap(cookie, WRONG)).status).toBe(400);

      const fifth = await swap(cookie, WRONG);
      expect(fifth.status).toBe(401);
      expect(fifth.body).toEqual({ error: { code: 'ACCESS_ENDED' } });
      expect((await current(cookie)).status).toBe(401);
      expect((await current(other)).status).toBe(200);
      expect(stored().passwordHash).toBe(hash);
      expect(await loginStatus(PASSWORD)).toBe(429);
    });
  });

  it('US5.4: nome bloqueado por fora → TRY_LATER, sem conferir, sem encerrar nem prolongar', async () => {
    const cookie = await enter();
    const hash = stored().passwordHash;
    for (let n = 0; n < 5; n += 1) expect(await loginStatus(WRONG)).toBe(401);
    const lockedUntil = attempts()[0]?.lockedUntil;
    storage.accounts.calls = [];

    const response = await swap(cookie);
    expect(response.status).toBe(429);
    expect(response.body).toEqual({ error: { code: 'TRY_LATER' } });
    expect(storage.accounts.calls).toEqual(['findAccess', 'updateAttempts']);
    expect(attempts()[0]?.lockedUntil).toEqual(lockedUntil);
    await expectNothingChanged(hash, cookie);

    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + FIFTEEN_MINUTES + 1000 });
    expect((await swap(cookie)).status).toBe(204);
  });

  it('US5.5: a troca bem-sucedida zera a contagem', async () => {
    const cookie = await enter();
    for (let n = 0; n < 4; n += 1) expect((await swap(cookie, WRONG)).status).toBe(400);
    expect((await swap(cookie)).status).toBe(204);
    expect(attempts()).toEqual([]);
    for (let n = 0; n < 4; n += 1) expect(await loginStatus(WRONG)).toBe(401);
    expect(await loginStatus(NEW)).toBe(200);
  });

  it('conta redefinida durante a conferência prevalece: 401 e a troca não é gravada', async () => {
    const cookie = await enter();
    const hash = stored().passwordHash;
    vi.spyOn(storage.accounts, 'changePassword').mockResolvedValue(false);
    const response = await swap(cookie);
    expect(response.status).toBe(401);
    expect(response.body).toEqual({ error: { code: 'UNAUTHORIZED' } });
    expect(stored().passwordHash).toBe(hash);
  });

  describe('sem armazenamento → 503, nunca o resultado da senha', () => {
    it('antes de conferir o acesso', async () => {
      const cookie = await enter();
      storage.available = false;
      const response = await swap(cookie, WRONG);
      expect(response.status).toBe(503);
      expect(response.body).toEqual({ error: { code: 'STORAGE_UNAVAILABLE' } });
    });

    for (const operation of ['updateAttempts', 'findByName', 'changePassword'] as const) {
      it(`falha em ${operation}`, async () => {
        const cookie = await enter();
        const hash = stored().passwordHash;
        vi.spyOn(storage.accounts, operation).mockRejectedValue(new StorageUnavailableError());
        const response = await swap(cookie);
        expect(response.status).toBe(503);
        expect(response.body).toEqual({ error: { code: 'STORAGE_UNAVAILABLE' } });
        expect(stored().passwordHash).toBe(hash);
      });
    }
  });
});
