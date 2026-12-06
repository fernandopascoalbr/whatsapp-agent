// Gestão de contas pelo administrador (US4, US2.5; contracts/http-api.md, /api/accounts).
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { CURRENT_ACCEPT_VERSION } from '../src/storage/index.js';
import { StorageUnavailableError } from '../src/storage/storage.js';
import { ADMIN, COMMON, HEADER, login, PASSWORD, seedAccount, signedIn, signIn } from './accounts.js';
import { captureOutput, type Capture } from './capture-output.js';
import { FakeEvolution } from './fake-evolution.js';
import { FakeStorage } from './fake-storage.js';
import { MESSAGE_DATA } from './notice-data.js';
import { TEST_SECRETS, testEnv } from './test-env.js';

const TARGET = 'Sentinela.Alvo';
const PROVISIONAL = 'SENTINELA-senha-provisoria';
const RESET = 'SENTINELA-senha-redefinida';
const WRONG = 'SENTINELA-senha-errada';
const LINK = `wa-${'ab'.repeat(16)}`;

const evolution = new FakeEvolution(TEST_SECRETS.EVOLUTION_API_KEY);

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

  beforeAll(() => evolution.start());
  afterAll(() => evolution.stop());

  beforeEach(async () => {
    evolution.reset();
    storage = new FakeStorage();
    app = await createApp(testEnv({ EVOLUTION_BASE_URL: evolution.url }), storage);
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
  describe('vínculo de WhatsApp (US4, FR-010, FR-011)', () => {
    const tools = (name = TARGET) => named(name);
    const linkOfTarget = () =>
      storage.connections.list.find((item) => item.accountId === tools().id)?.link;

    /** Conta alvo com vínculo vigente e a instância dele na integração. */
    async function linkedTarget(options: { active?: boolean; instance?: string | null } = {}) {
      const { id } = await target({ active: options.active });
      storage.connections.list.push({
        accountId: id,
        link: { name: LINK, state: 'linked' },
        notices: { total: 2, lastReceivedAt: null, types: {} },
      });
      if (options.instance !== null) evolution.instances.set(LINK, options.instance ?? 'open');
      return id;
    }

    const unchanged = (hash: string) => {
      expect(named(TARGET).passwordHash).toBe(hash);
      expect(named(TARGET).mustChangePassword).toBe(false);
    };

    it('US4.1: encerra o vínculo, preserva os avisos e depois da troca a conta vê não conectado', async () => {
      const id = await linkedTarget();
      expect((await reset()).status).toBe(204);
      expect(evolution.triggers()).toEqual([
        `DELETE /instance/logout/${LINK}`,
        `DELETE /instance/delete/${LINK}`,
      ]);
      expect(evolution.instances.size).toBe(0);
      expect(linkOfTarget()).toBeUndefined();
      expect(storage.connections.read(id).total).toBe(2);
      expect(named(TARGET).mustChangePassword).toBe(true);
      const cookie = await signIn(app, TARGET, RESET);
      expect((await request(app.getHttpServer()).put('/api/session/password').set(...HEADER).set('cookie', cookie).send({ currentPassword: RESET, newPassword: 'SENTINELA-nova-definitiva' })).status).toBe(204);
      const view = await request(app.getHttpServer())
        .get('/api/whatsapp/session')
        .set('cookie', await signIn(app, TARGET, 'SENTINELA-nova-definitiva'));
      expect(view.body).toEqual({ state: 'disconnected' });
      expect(storage.connections.read(id).total).toBe(2);
    });

    it('US4.12: conta desativada com vínculo segue desativada, sem vínculo e com avisos', async () => {
      const id = await linkedTarget({ active: false });
      expect((await reset()).status).toBe(204);
      expect(named(TARGET)).toMatchObject({ active: false, mustChangePassword: true });
      expect(linkOfTarget()).toBeUndefined();
      expect(storage.connections.read(id).total).toBe(2);
    });

    it('US4.9: nenhuma recusa determinável aciona a integração, e nada muda', async () => {
      await linkedTarget();
      const { passwordHash } = named(TARGET);
      const common = await signedIn(app, storage, { role: 'common', name: COMMON });
      const refusals: [string, () => request.Test, number][] = [
        ['sem acesso', () => send('put', '/api/accounts/password', { name: TARGET, password: RESET }, 'account_session=x'), 401],
        ['sem ser administrador', () => send('put', '/api/accounts/password', { name: TARGET, password: RESET }, common), 403],
        ['alvo protegido', () => reset(RESET, ADMIN), 403],
        ['conta inexistente', () => reset(RESET, 'sentinela.ausente'), 404],
        ['nome ausente', () => reset(RESET, 7), 400],
        ['senha fora das regras', () => reset('curta'), 400],
      ];
      for (const [, attempt, code] of refusals) expect((await attempt()).status).toBe(code);
      vi.spyOn(storage.accounts, 'findByName').mockRejectedValueOnce(new StorageUnavailableError());
      expect((await reset()).status).toBe(503);
      expect(evolution.calls).toEqual([]);
      expect(linkOfTarget()).toEqual({ name: LINK, state: 'linked' });
      unchanged(passwordHash);
      expect(evolution.instances.get(LINK)).toBe('open');
    });

    it('vínculo removido pelo celular (logout 400, delete 200) conclui a redefinição (O7)', async () => {
      await linkedTarget({ instance: 'close' });
      expect((await reset()).status).toBe(204);
      expect(linkOfTarget()).toBeUndefined();
      expect(evolution.instances.size).toBe(0);
    });

    it('instância perdida (404 em tudo) conclui a redefinição (O7)', async () => {
      await linkedTarget({ instance: null });
      expect((await reset()).status).toBe(204);
      expect(linkOfTarget()).toBeUndefined();
    });

    describe('sem vínculo, a integração precisa responder', () => {
      it('disponível: conclui, sem acionar', async () => {
        await target();
        expect((await reset()).status).toBe(204);
        expect(evolution.triggers()).toEqual([]);
        expect(named(TARGET).mustChangePassword).toBe(true);
      });

      it.each([
        ['indisponível', 503],
        ['com chave recusada', 401],
      ])('%s: 503 e nada muda', async (_label, status) => {
        await target();
        const { passwordHash } = named(TARGET);
        evolution.forcedStatus = status;
        await expectError(reset(), 503, 'INTEGRATION_UNAVAILABLE');
        unchanged(passwordHash);
      });

      it('com a integração parada: 503 e nada muda', async () => {
        await target();
        const { passwordHash } = named(TARGET);
        await evolution.stop();
        try {
          await expectError(reset(), 503, 'INTEGRATION_UNAVAILABLE');
        } finally {
          await evolution.start();
        }
        unchanged(passwordHash);
      });
    });

    it('O8: status e corpo iguais com e sem vínculo, no sucesso e em cada recusa', async () => {
      const answers = async () => {
        const out: unknown[] = [];
        for (const attempt of [
          () => reset(),
          () => reset(RESET, ADMIN),
          () => reset(RESET, 'sentinela.ausente'),
          () => reset('curta'),
        ]) {
          const response = await attempt();
          out.push([response.status, response.body]);
        }
        evolution.forcedStatus = 503;
        const down = await reset();
        evolution.forcedStatus = undefined;
        out.push([down.status, down.body]);
        return out;
      };
      await target();
      const without = await answers();
      await storage.accounts.accounts.splice(storage.accounts.accounts.findIndex((a) => a.name === TARGET), 1);
      await linkedTarget();
      const withLink = await answers();
      expect(withLink).toEqual(without);
    });

    it('encerramento não confirmado: 503, vínculo em encerramento, e repetir conclui', async () => {
      await linkedTarget();
      const { passwordHash } = named(TARGET);
      evolution.routeStatus.set(`DELETE /instance/delete/${LINK}`, 500);
      await expectError(reset(), 503, 'INTEGRATION_UNAVAILABLE');
      unchanged(passwordHash);
      expect(linkOfTarget()).toEqual({ name: LINK, state: 'ending' });
      evolution.routeStatus.clear();
      expect((await reset()).status).toBe(204);
      expect(linkOfTarget()).toBeUndefined();
    });

    it('armazenamento caindo depois do encerramento: vínculo encerrado, senha intacta, repetir conclui', async () => {
      await linkedTarget();
      const { passwordHash } = named(TARGET);
      vi.spyOn(storage.accounts, 'replacePassword').mockRejectedValueOnce(new StorageUnavailableError());
      await expectError(reset(), 503, 'STORAGE_UNAVAILABLE');
      unchanged(passwordHash);
      expect(linkOfTarget()).toBeUndefined();
      expect(evolution.instances.size).toBe(0);
      expect((await reset()).status).toBe(204);
      expect(named(TARGET).mustChangePassword).toBe(true);
    });

    it('US4.5, US4.8, FR-010, FR-011: desativar, reativar e trocar a própria senha não mudam a conexão', async () => {
      const id = await linkedTarget();
      const cookie = await signIn(app, TARGET, PROVISIONAL);
      await status('disabled');
      await status('active');
      expect(linkOfTarget()).toEqual({ name: LINK, state: 'linked' });
      const fresh = await signIn(app, TARGET, PROVISIONAL);
      const changed = await request(app.getHttpServer())
        .put('/api/session/password')
        .set(...HEADER)
        .set('cookie', fresh)
        .send({ currentPassword: PROVISIONAL, newPassword: 'SENTINELA-nova-definitiva' });
      expect(changed.status).toBe(204);
      expect(linkOfTarget()).toEqual({ name: LINK, state: 'linked' });
      expect(evolution.instances.get(LINK)).toBe('open');
      expect(evolution.triggers()).toEqual([]);
      expect(storage.connections.read(id).total).toBe(2);
      void cookie;
    });

    it('recuperar o administrador não muda a conexão dele', async () => {
      const before = structuredClone(storage.connections.list);
      const admin = tools(ADMIN);
      await storage.accounts.replacePassword(admin.id, admin.passwordHash, false, Buffer.from('k'));
      expect(storage.connections.list).toEqual(before);
      expect(evolution.calls).toEqual([]);
    });
  });
  describe('selagem do conteúdo na redefinição (US2.3 a US2.10, FR-009, FR-010)', () => {
    const DEFINITIVE = 'SENTINELA-nova-definitiva';
    const get = (path: string, cookie: string) =>
      request(app.getHttpServer()).get(path).set(...HEADER).set('cookie', cookie);
    const future = () => Math.floor(Date.now() / 1000) + 5;
    const notify = (id: string, instance: string) =>
      request(app.getHttpServer())
        .post('/webhooks/evolution')
        .set('x-webhook-secret', TEST_SECRETS.WEBHOOK_SECRET)
        .send({
          event: 'messages.upsert',
          instance,
          date_time: 'x',
          data: { ...MESSAGE_DATA, key: { ...MESSAGE_DATA.key, id }, messageTimestamp: future() },
        });
    const linkName = (name = TARGET) => storage.connections.list.find((item) => item.accountId === named(name).id)!.link!.name;
    const linkOf = () => storage.connections.list.find((item) => item.accountId === named(TARGET).id)?.link;
    const conversations = async (cookie: string) => (await get('/api/inbox/conversations', cookie)).body.items;

    /** Conta alvo vinculada com aceite e uma mensagem guardada; devolve o acesso dela. */
    async function collected() {
      await target();
      const cookie = await signIn(app, TARGET, PROVISIONAL);
      const paired = await request(app.getHttpServer())
        .post('/api/whatsapp/session/pairing')
        .set(...HEADER)
        .set('cookie', cookie)
        .send({ inboxVersion: CURRENT_ACCEPT_VERSION });
      expect(paired.status).toBe(200);
      await notify('antes', linkName());
      expect(storage.inbox.saved).toHaveLength(1);
      expect(await conversations(cookie)).toHaveLength(1);
      return cookie;
    }

    /** A nova senha, já definitiva, entra e lê. */
    async function enter(password: string) {
      const cookie = await signIn(app, TARGET, password);
      const changed = await request(app.getHttpServer())
        .put('/api/session/password')
        .set(...HEADER)
        .set('cookie', cookie)
        .send({ currentPassword: password, newPassword: DEFINITIVE });
      expect(changed.status).toBe(204);
      return signIn(app, TARGET, DEFINITIVE);
    }

    it('US2.3, US2.6: a redefinição sela; a caixa começa vazia com a data; os avisos seguem visíveis', async () => {
      await collected();
      expect((await reset()).status).toBe(204);
      const cookie = await enter(RESET);
      expect(await conversations(cookie)).toEqual([]);
      const overview = (await get('/api/inbox', cookie)).body;
      expect(Date.parse(overview.sealedAt)).not.toBeNaN();
      expect(overview).toMatchObject({ collecting: false, linkState: null });
      const notices = (await get('/api/whatsapp/notices', cookie)).body;
      expect(notices.total).toBe(1);
      expect(notices.types).toBeDefined();
    });

    it('US2.4: resposta, status e corpo iguais com conteúdo, sem conteúdo e sem vínculo', async () => {
      await collected();
      const empty = await seedAccount(storage, { name: 'Sentinela.Vazia', password: PROVISIONAL, role: 'common' });
      storage.connections.list.push({
        accountId: empty.id,
        link: { name: `wa-${'cd'.repeat(16)}`, state: 'linked' },
        notices: { total: 0, lastReceivedAt: null, types: {} },
      });
      evolution.instances.set(`wa-${'cd'.repeat(16)}`, 'open');
      await seedAccount(storage, { name: 'Sentinela.Livre', password: PROVISIONAL, role: 'common' });
      const answers = [];
      for (const name of [TARGET, 'Sentinela.Vazia', 'Sentinela.Livre']) {
        const response = await reset(RESET, name);
        answers.push([response.status, response.text, response.headers['content-type']]);
      }
      expect(new Set(answers.map((answer) => JSON.stringify(answer))).size).toBe(1);
      expect(answers[0]?.[0]).toBe(204);
    });

    for (const [label, fail, code] of [
      [
        'acesso do administrador vencido',
        () =>
          vi.spyOn(storage.accounts, 'replacePassword').mockImplementationOnce(async () => {
            storage.accounts.accesses.clear();
            return false;
          }),
        401,
      ],
      [
        'armazenamento caindo depois do encerramento',
        () => vi.spyOn(storage.accounts, 'replacePassword').mockRejectedValueOnce(new StorageUnavailableError()),
        503,
      ],
    ] as const) {
      it(`US2.9: ${label}: vínculo encerrado e não desfeito, senha antiga lê o conteúdo, nada coleta`, async () => {
        const first = await collected();
        const { passwordHash } = named(TARGET);
        const sealed = storage.connections.list.find((item) => item.accountId === named(TARGET).id)!.settings!.seal;
        fail();
        expect((await reset()).status).toBe(code);
        expect(named(TARGET).passwordHash).toBe(passwordHash);
        expect(linkOf()).toBeUndefined();
        expect(evolution.instances.size).toBe(0);
        expect(storage.connections.list.find((item) => item.accountId === named(TARGET).id)!.settings!.seal).toBe(sealed);
        expect(storage.accounts.accounts.find((account) => account.name === TARGET)?.mustChangePassword).toBe(false);
        void first;
        // A sessão do administrador pode ter se encerrado: a verificação segue pela conta alvo.
        const again = await signIn(app, TARGET, PROVISIONAL);
        expect(await conversations(again)).toHaveLength(1);
        const overview = (await get('/api/inbox', again)).body;
        expect(overview).toMatchObject({ collecting: false, linkState: null, sealedAt: null });
        const saved = storage.inbox.saved.length;
        const pairing = await request(app.getHttpServer())
          .post('/api/whatsapp/session/pairing')
          .set(...HEADER)
          .set('cookie', again)
          .send({ inboxVersion: CURRENT_ACCEPT_VERSION });
        expect(pairing.status).toBe(200);
        await notify('depois', linkName());
        expect(storage.inbox.saved).toHaveLength(saved + 1);
        expect((await get('/api/inbox', again)).body.collecting).toBe(true);
        expect(await conversations(again)).toHaveLength(1);
      });
    }

    it('recusa antes da gravação (integração fora, sem vínculo) não sela', async () => {
      await target();
      evolution.routeStatus.set('GET /instance/fetchInstances', 500);
      await seedAccount(storage, { name: 'Sentinela.Livre', password: PROVISIONAL, role: 'common' });
      const before = structuredClone(storage.connections.list);
      const response = await reset(RESET, 'Sentinela.Livre');
      expect(response.status).toBeGreaterThanOrEqual(400);
      expect(storage.connections.list).toEqual(before);
    });

    it('US2.10: troca da própria senha e recuperação do administrador não selam', async () => {
      const cookie = await collected();
      const settings = () => storage.connections.list.find((item) => item.accountId === named(TARGET).id)!.settings!;
      const changed = await request(app.getHttpServer())
        .put('/api/session/password')
        .set(...HEADER)
        .set('cookie', cookie)
        .send({ currentPassword: PROVISIONAL, newPassword: DEFINITIVE });
      expect(changed.status).toBe(204);
      expect(settings()).toMatchObject({ seal: 0, sealedAt: null });
      const admin = named(ADMIN);
      await storage.accounts.replacePassword(admin.id, admin.passwordHash, false, Buffer.from('k'));
      expect(settings()).toMatchObject({ seal: 0, sealedAt: null });
      expect(await conversations(await signIn(app, TARGET, DEFINITIVE))).toHaveLength(1);
    });
  });
});
