// Intercalações sobre a conexão, forçadas por retenção na integração e no armazenamento falsos,
// nunca por espera de tempo (FR-003, FR-018, FR-019, SC-004).
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { tokenHash } from '../src/features/accounts/index.js';
import { ConnectionLocks, LOCK_LIMITS } from '../src/features/connections/index.js';
import { TIMEOUTS } from '../src/integrations/evolution/index.js';
import { OPERATION_MS } from '../src/storage/index.js';
import { HEADER, seedAccount, signIn } from './accounts.js';
import { captureOutput, type Capture } from './capture-output.js';
import { FakeEvolution, type Held } from './fake-evolution.js';
import { MESSAGE_DATA } from './notice-data.js';
import { FakeStorage } from './fake-storage.js';
import { TEST_SECRETS, testEnv } from './test-env.js';

const QR = 'data:image/png;base64,SENTINELAQR1';
const A = 'sentinela.ana';
const B = 'sentinela.bia';
const CREATE = 'POST /instance/create';
const CONNECT = 'GET /instance/connect/';
const LOGOUT = 'DELETE /instance/logout/';
const STATE = 'GET /instance/connectionState/';
const AVAILABILITY = 'GET /instance/fetchInstances';
const DELETE = 'DELETE /instance/delete/';
const NEW_PASSWORD = 'SENTINELA-senha-redefinida';
const WAIT = LOCK_LIMITS.waitMs;

const evolution = new FakeEvolution(TEST_SECRETS.EVOLUTION_API_KEY);

describe('intercalações sobre a conexão', () => {
  let storage: FakeStorage;
  let app: NestExpressApplication;
  let capture: Capture;
  let locks: ConnectionLocks;

  beforeAll(() => evolution.start());
  afterAll(() => evolution.stop());

  beforeEach(async () => {
    evolution.reset();
    storage = new FakeStorage();
    app = await createApp(testEnv({ EVOLUTION_BASE_URL: evolution.url }), storage);
    await app.init();
    locks = app.get(ConnectionLocks);
    capture = captureOutput();
  });

  afterEach(async () => {
    const output = capture.text();
    capture.restore();
    vi.restoreAllMocks();
    LOCK_LIMITS.waitMs = WAIT;
    await app.close();
    expect(output).not.toMatch(/sentinela|wa-[0-9a-f]{32}/i);
  });

  interface Member {
    id: string;
    name: string;
    cookie: string;
  }

  async function member(name: string = A): Promise<Member> {
    const { id } = await seedAccount(storage, { name, role: 'common' });
    return { id, name, cookie: await signIn(app, name) };
  }

  /** Outro acesso da mesma conta, como em outro navegador. */
  const again = async (account: Member): Promise<Member> => ({
    ...account,
    cookie: await signIn(app, account.name),
  });

  function call(method: 'get' | 'post' | 'delete', path: string, { cookie }: Member) {
    const server = request(app.getHttpServer());
    // `then` dispara o pedido já, sem esperar a resposta.
    return server[method](path)
      .set(...HEADER)
      .set('cookie', cookie)
      .then((response) => response);
  }

  const state = (account: Member) => call('get', '/api/whatsapp/session', account);
  const pair = (account: Member) => call('post', '/api/whatsapp/session/pairing', account);
  const disconnect = (account: Member) => call('delete', '/api/whatsapp/session', account);
  const notify = (instance: string) =>
    request(app.getHttpServer())
      .post('/webhooks/evolution')
      .set('x-webhook-secret', TEST_SECRETS.WEBHOOK_SECRET)
      .send({ event: 'messages.upsert', instance, data: MESSAGE_DATA, date_time: 'SENTINELA-HORARIO' });

  const linkOf = ({ id }: Member) =>
    structuredClone(storage.connections.list.find((item) => item.accountId === id)?.link);

  /** Conta já com um vínculo confirmado, aguardando a leitura do QR code. */
  async function linked(account: Member) {
    expect((await pair(account)).status).toBe(200);
    return linkOf(account)!.name;
  }

  const queued = (account: Member, count = 1) =>
    vi.waitFor(() => expect(locks.waiting(account.id)).toBe(count));

  function expectUnauthorized(response: { status: number; body: unknown; text: string }) {
    expect(response.status).toBe(401);
    expect(response.body).toEqual({ error: { code: 'UNAUTHORIZED' } });
    expect(response.text).not.toContain('base64');
  }

  /** Formas de um acesso deixar de valer sem ser pela redefinição. */
  const ENDINGS: readonly (readonly [string, (account: Member) => Promise<unknown>])[] = [
    ['saída', (account) => call('delete', '/api/session', account)],
    [
      'expiração',
      async ({ cookie }) => {
        const hash = tokenHash(cookie.split('=')[1]!).toString('hex');
        storage.accounts.accesses.get(hash)!.expiresAt = new Date(Date.now() - 1);
      },
    ],
    [
      'desativação seguida de reativação',
      async ({ id }) => {
        await storage.accounts.setActive(id, false);
        await storage.accounts.setActive(id, true);
      },
    ],
    [
      'recuperação',
      async ({ id }) => {
        const { passwordHash } = storage.accounts.accounts.find((account) => account.id === id)!;
        await storage.accounts.replacePassword(id, passwordHash, false, Buffer.from('chave'));
      },
    ],
  ];

  describe('US4.7: o acesso termina depois de a integração ser acionada', () => {
    for (const [ending, end] of ENDINGS) {
      it(`parear criando, ${ending}: 401 sem QR code, e o vínculo fica na conta`, async () => {
        const a = await member();
        const held = evolution.hold(CREATE);
        const pending = pair(a);
        await held.arrived;
        const { name } = linkOf(a)!;
        await end(a);
        await held.respond();
        expectUnauthorized(await pending);
        expect(linkOf(a)).toEqual({ name, state: 'linked' });
        expect((await pair(await again(a))).body).toEqual({ state: 'connecting', qrCode: QR });
        expect(linkOf(a)?.name).toBe(name);
      });

      it(`renovar, ${ending}: 401 sem QR code, e o vínculo fica na conta`, async () => {
        const a = await member();
        const name = await linked(a);
        const held = evolution.hold(CONNECT);
        const pending = pair(a);
        await held.arrived;
        await end(a);
        await held.respond();
        expectUnauthorized(await pending);
        expect(linkOf(a)).toEqual({ name, state: 'linked' });
        expect((await disconnect(await again(a))).status).toBe(204);
        expect(linkOf(a)).toBeUndefined();
      });

      it(`desconectar, ${ending}: segue até o fim e responde 401`, async () => {
        const a = await member();
        const name = await linked(a);
        const held = evolution.hold(LOGOUT);
        const pending = disconnect(a);
        await held.arrived;
        await end(a);
        await held.respond();
        expectUnauthorized(await pending);
        expect(linkOf(a)).toBeUndefined();
        expect(evolution.instances.has(name)).toBe(false);
      });
    }
  });

  describe('US4.10: o acesso termina enquanto o pedido espera', () => {
    for (const [ending, end] of ENDINGS) {
      for (const [label, operation] of [
        ['parear', pair],
        ['desconectar', disconnect],
      ] as const) {
        for (const withLink of [true, false]) {
          it(`${label} ${withLink ? 'com' : 'sem'} vínculo, ${ending}: 401, sem acionar`, async () => {
            const a = await member();
            if (withLink) await linked(a);
            const other = await again(a);
            // A operação à frente ocupa a conexão: renovando, ou desconectando sem vínculo.
            const held = evolution.hold(withLink ? CONNECT : AVAILABILITY);
            const ahead = withLink ? pair(a) : disconnect(a);
            await held.arrived;
            const waiting = operation(other);
            await queued(a);
            await end(other);
            const [link, calls] = [linkOf(a), evolution.calls.length];
            await held.respond();
            await ahead;
            expectUnauthorized(await waiting);
            expect(evolution.calls).toHaveLength(calls);
            expect(linkOf(a)).toEqual(link);
          });
        }
      }
    }
  });

  describe('US4.11: um pedido antigo retido não altera o vínculo novo', () => {
    /** Termina o acesso antigo, pede o pareamento com um novo e libera o antigo. */
    async function overtake(old: Member, release: () => Promise<unknown>) {
      const fresh = await again(old);
      await call('delete', '/api/session', old);
      const next = pair(fresh);
      await queued(old);
      await release();
      return { fresh, response: await next };
    }

    async function expectNewLink(account: Member, response: { status: number; body: unknown }) {
      expect(response.status).toBe(200);
      expect(response.body).toEqual({ state: 'connecting', qrCode: QR });
      const link = linkOf(account)!;
      expect(link.state).toBe('linked');
      expect(evolution.instances.get(link.name)).toBe('connecting');
      return link.name;
    }

    it('parear retido antes de acionar: 401 sem acionar', async () => {
      const a = await member();
      const name = await linked(a);
      evolution.calls = [];
      const held = evolution.hold(STATE);
      const old = pair(a);
      await held.arrived;
      const { response } = await overtake(a, () => held.respond());
      expectUnauthorized(await old);
      expect(await expectNewLink(a, response)).toBe(name);
      expect(evolution.triggers()).toEqual([`GET /instance/connect/${name}`]);
    });

    it('desconectar retido antes de acionar, na leitura do vínculo: 401 sem acionar', async () => {
      const a = await member();
      const name = await linked(a);
      evolution.calls = [];
      let release = () => {};
      const gate = new Promise<void>((resolve) => (release = resolve));
      const read = storage.connections.findLink.bind(storage.connections);
      const held = vi
        .spyOn(storage.connections, 'findLink')
        .mockImplementationOnce(async (id) => {
          await gate;
          return read(id);
        });
      const old = disconnect(a);
      await vi.waitFor(() => expect(held).toHaveBeenCalled());
      const { response } = await overtake(a, async () => release());
      expectUnauthorized(await old);
      expect(await expectNewLink(a, response)).toBe(name);
      expect(evolution.triggers()).toEqual([`GET /instance/connect/${name}`]);
    });

    it('criação respondida: o pareamento novo retoma o mesmo vínculo', async () => {
      const a = await member();
      const held = evolution.hold(CREATE);
      const old = pair(a);
      await held.arrived;
      const { name } = linkOf(a)!;
      const { response } = await overtake(a, () => held.respond());
      expectUnauthorized(await old);
      expect(await expectNewLink(a, response)).toBe(name);
    });

    it('criação abandonada e executada depois: o vínculo novo fica intacto', async () => {
      const a = await member();
      const held = evolution.hold(CREATE);
      const old = pair(a);
      await held.arrived;
      const { name } = linkOf(a)!;
      const { response } = await overtake(a, () => held.drop());
      expect((await old).status).toBe(503);
      const fresh = await expectNewLink(a, response);
      expect(fresh).not.toBe(name);
      await held.execute();
      expect(linkOf(a)).toEqual({ name: fresh, state: 'linked' });
      expect(evolution.instances.get(fresh)).toBe('connecting');
      expect((await notify(name)).status).toBe(404);
    });

    it('desconexão respondida: 401, e o pareamento novo cria outro vínculo', async () => {
      const a = await member();
      const name = await linked(a);
      const held = evolution.hold(LOGOUT);
      const old = disconnect(a);
      await held.arrived;
      const { response } = await overtake(a, () => held.respond());
      expectUnauthorized(await old);
      expect(await expectNewLink(a, response)).not.toBe(name);
    });

    it('desconexão abandonada e executada depois: o vínculo novo fica intacto', async () => {
      const a = await member();
      const name = await linked(a);
      const held = evolution.hold(LOGOUT);
      const old = disconnect(a);
      await held.arrived;
      const { response } = await overtake(a, () => held.drop());
      expect((await old).status).toBe(503);
      const fresh = await expectNewLink(a, response);
      expect(fresh).not.toBe(name);
      await held.execute();
      expect(linkOf(a)).toEqual({ name: fresh, state: 'linked' });
      expect(evolution.instances.get(fresh)).toBe('connecting');
    });
  });

  describe('operações simultâneas', () => {
    it('dois pareamentos da mesma conta resultam em um vínculo', async () => {
      const a = await member();
      const other = await again(a);
      const held = evolution.hold(CREATE);
      const first = pair(a);
      await held.arrived;
      const second = pair(other);
      await queued(a);
      expect(evolution.triggers()).toEqual([CREATE]);
      await held.respond();
      for (const response of await Promise.all([first, second])) expect(response.status).toBe(200);
      const { name } = linkOf(a)!;
      expect(evolution.triggers()).toEqual([CREATE, `GET /instance/connect/${name}`]);
      expect([...evolution.instances.keys()]).toEqual([name]);
      expect(storage.connections.list).toHaveLength(1);
    });

    it('parear e depois desconectar: o efeito é o das duas, nessa ordem', async () => {
      const a = await member();
      const held = evolution.hold(CREATE);
      const first = pair(a);
      await held.arrived;
      const second = disconnect(a);
      await queued(a);
      await held.respond();
      expect((await first).status).toBe(200);
      expect((await second).status).toBe(204);
      expect(linkOf(a)).toBeUndefined();
      expect(evolution.instances.size).toBe(0);
    });

    it('desconectar e depois parear: sobra o vínculo novo', async () => {
      const a = await member();
      const name = await linked(a);
      const held = evolution.hold(LOGOUT);
      const first = disconnect(a);
      await held.arrived;
      const second = pair(a);
      await queued(a);
      await held.respond();
      expect((await first).status).toBe(204);
      expect((await second).status).toBe(200);
      expect(linkOf(a)?.name).not.toBe(name);
      expect([...evolution.instances.keys()]).toEqual([linkOf(a)!.name]);
    });

    it('com a operação de A retida, B consulta, pareia e desconecta sem esperar', async () => {
      const a = await member();
      const b = await member(B);
      const held = evolution.hold(CREATE);
      const pending = pair(a);
      await held.arrived;
      expect((await pair(b)).status).toBe(200);
      expect((await state(b)).body).toEqual({ state: 'connecting' });
      expect((await state(a)).status).toBe(200);
      expect((await disconnect(b)).status).toBe(204);
      expect(locks.waiting(b.id)).toBe(0);
      await held.respond();
      expect((await pending).status).toBe(200);
    });

    it('espera esgotada: 503, e o pedido nunca é executado depois', async () => {
      const a = await member();
      await linked(a);
      const held = evolution.hold(CONNECT);
      const first = pair(a);
      await held.arrived;
      LOCK_LIMITS.waitMs = 30;
      const calls = evolution.calls.length;
      const refused = await disconnect(a);
      expect(refused.status).toBe(503);
      expect(refused.body).toEqual({ error: { code: 'INTEGRATION_UNAVAILABLE' } });
      expect(locks.waiting(a.id)).toBe(0);
      await held.respond();
      expect((await first).status).toBe(200);
      expect(evolution.calls).toHaveLength(calls);
      expect(linkOf(a)?.state).toBe('linked');
      expect((await disconnect(a)).status).toBe(204);
    });
  });

  describe('armazenamento que cai no meio não trava a conta', () => {
    async function interrupted(held: Held, pending: ReturnType<typeof pair>) {
      await held.arrived;
      storage.available = false;
      await held.respond();
      const response = await pending;
      expect(response.status).toBe(503);
      expect(response.body).toEqual({ error: { code: 'STORAGE_UNAVAILABLE' } });
      storage.available = true;
    }

    it('durante a criação: o que sobrou não é vínculo, e parear de novo funciona', async () => {
      const a = await member();
      const held = evolution.hold(CREATE);
      await interrupted(held, pair(a));
      const { name, state: left } = linkOf(a)!;
      expect(left).toBe('creating');
      expect((await state(a)).body).toEqual({ state: 'disconnected' });
      expect((await notify(name)).status).toBe(404);
      expect((await pair(a)).status).toBe(200);
      expect(linkOf(a)?.name).not.toBe(name);
      expect((await disconnect(a)).status).toBe(204);
    });

    it('durante a desconexão: o vínculo fica em encerramento, e repetir conclui', async () => {
      const a = await member();
      const name = await linked(a);
      const held = evolution.hold(LOGOUT);
      await interrupted(held, disconnect(a));
      expect(linkOf(a)).toEqual({ name, state: 'ending' });
      expect((await disconnect(a)).status).toBe(204);
      expect(linkOf(a)).toBeUndefined();
    });
  });

  describe('redefinição de senha da conta (US4.4, US4.7, US4.10, US4.16, O1, O9)', () => {
    async function administrator(): Promise<Member> {
      const { id, name } = await seedAccount(storage);
      return { id, name, cookie: await signIn(app, name) };
    }

    const reset = (target: Member, admin: Member) =>
      request(app.getHttpServer())
        .put('/api/accounts/password')
        .set(...HEADER)
        .set('cookie', admin.cookie)
        .send({ name: target.name, password: NEW_PASSWORD })
        .then((response) => response);

    const passwordOf = ({ id }: Member) =>
      storage.accounts.accounts.find((account) => account.id === id)!.passwordHash;

    /** Retém a gravação da senha: o encerramento já foi confirmado, a trava segue ocupada. */
    function holdPassword() {
      let release = () => {};
      const gate = new Promise<void>((resolve) => (release = resolve));
      const write = storage.accounts.replacePassword.bind(storage.accounts);
      const spy = vi
        .spyOn(storage.accounts, 'replacePassword')
        .mockImplementationOnce(async (...args) => {
          await gate;
          return write(...args);
        });
      return { release, reached: () => vi.waitFor(() => expect(spy).toHaveBeenCalled()) };
    }

    it('US4.4: pareamento retido na integração: a redefinição espera, e a conta fica sem vínculo', async () => {
      const a = await member();
      const admin = await administrator();
      const held = evolution.hold(CREATE);
      const pairing = pair(a);
      await held.arrived;
      const { name } = linkOf(a)!;
      const resetting = reset(a, admin);
      await queued(a);
      expect(evolution.triggers()).toEqual([CREATE]);
      await held.respond();
      expect((await pairing).status).toBe(200);
      expect((await resetting).status).toBe(204);
      expect(linkOf(a)).toBeUndefined();
      expect(evolution.instances.size).toBe(0);
      expect((await notify(name)).status).toBe(404);
      expectUnauthorized(await pair(a));
    });

    it('US4.4: pareamento abandonado: a redefinição conclui, e o efeito atrasado não liga nada', async () => {
      const a = await member();
      const admin = await administrator();
      const held = evolution.hold(CREATE);
      const pairing = pair(a);
      await held.arrived;
      const { name } = linkOf(a)!;
      const resetting = reset(a, admin);
      await queued(a);
      await held.drop();
      expect((await pairing).status).toBe(503);
      expect((await resetting).status).toBe(204);
      await held.execute();
      expect(linkOf(a)).toBeUndefined();
      expect((await notify(name)).status).toBe(404);
    });

    it('O1: com a gravação da senha retida, nenhum pareamento da conta aciona e todos recebem 401', async () => {
      const a = await member();
      await linked(a);
      const old = await again(a);
      const admin = await administrator();
      const writing = holdPassword();
      const resetting = reset(a, admin);
      await writing.reached();
      // Acesso aberto durante o intervalo: a senha ainda é a antiga.
      const opened = await again(a);
      const calls = evolution.calls.length;
      const pairings = [pair(a), pair(old), pair(opened)];
      await queued(a, 3);
      writing.release();
      expect((await resetting).status).toBe(204);
      for (const response of await Promise.all(pairings)) expectUnauthorized(response);
      expect(evolution.calls).toHaveLength(calls);
      expect(linkOf(a)).toBeUndefined();
    });

    it('US2.5, US2.9: com a gravação da senha retida, o aviso do vínculo encerrado não guarda mensagem; ao fim o conteúdo anterior está selado', async () => {
      const a = await member();
      const name = await linked(a);
      const scope = storage.connections.scope(a.id)!;
      Object.assign(scope.settings, { acceptedVersion: 1, collectFrom: new Date(0) });
      const future = Math.floor(Date.now() / 1000) + 5;
      const send = (id: string) =>
        request(app.getHttpServer())
          .post('/webhooks/evolution')
          .set('x-webhook-secret', TEST_SECRETS.WEBHOOK_SECRET)
          .send({
            event: 'messages.upsert',
            instance: name,
            date_time: 'x',
            data: { ...MESSAGE_DATA, key: { ...MESSAGE_DATA.key, id }, messageTimestamp: future },
          });
      expect((await send('antes')).status).toBe(200);
      expect(storage.inbox.saved).toHaveLength(1);
      const admin = await administrator();
      const writing = holdPassword();
      const resetting = reset(a, admin);
      await writing.reached();
      expect((await send('durante')).status).toBe(404);
      expect(storage.inbox.saved).toHaveLength(1);
      expect(scope.settings.seal).toBe(0);
      writing.release();
      expect((await resetting).status).toBe(204);
      expect(scope.settings.seal).toBe(1);
      expect((await storage.inbox.conversations(a.id, { limit: 50 }, new Date())).items).toEqual([]);
    });

    it('O9, US4.10: acesso do administrador encerrado durante a espera: 401, sem acionar', async () => {
      const a = await member();
      const name = await linked(a);
      const admin = await administrator();
      const held = evolution.hold(CONNECT);
      const ahead = pair(a);
      await held.arrived;
      const { passwordHash } = storage.accounts.accounts.find(({ id }) => id === a.id)!;
      const resetting = reset(a, admin);
      await queued(a);
      await call('delete', '/api/session', admin);
      const calls = evolution.calls.length;
      await held.respond();
      await ahead;
      expectUnauthorized(await resetting);
      expect(evolution.calls).toHaveLength(calls);
      expect(linkOf(a)).toEqual({ name, state: 'linked' });
      expect(passwordOf(a)).toBe(passwordHash);
    });

    it('US4.7, FR-012: acesso do administrador encerrado depois do acionamento: encerra até o fim, senha intacta', async () => {
      const a = await member();
      const name = await linked(a);
      const admin = await administrator();
      const before = passwordOf(a);
      const held = evolution.hold(LOGOUT);
      const resetting = reset(a, admin);
      await held.arrived;
      await call('delete', '/api/session', admin);
      await held.respond();
      expectUnauthorized(await resetting);
      expect(linkOf(a)).toBeUndefined();
      expect(evolution.instances.has(name)).toBe(false);
      expect(passwordOf(a)).toBe(before);
    });

    it('US4.16: encerramento sem resposta: 503, senha intacta; a execução atrasada só alcança aquele vínculo e repetir conclui', async () => {
      const a = await member();
      const name = await linked(a);
      const admin = await administrator();
      const before = passwordOf(a);
      const held = evolution.hold(LOGOUT);
      const resetting = reset(a, admin);
      await held.arrived;
      await held.drop();
      const refused = await resetting;
      expect(refused.status).toBe(503);
      expect(refused.body).toEqual({ error: { code: 'INTEGRATION_UNAVAILABLE' } });
      expect(passwordOf(a)).toBe(before);
      expect(linkOf(a)).toEqual({ name, state: 'ending' });
      await held.execute();
      expect(locks.waiting(a.id)).toBe(0);
      expect((await reset(a, admin)).status).toBe(204);
      expect(linkOf(a)).toBeUndefined();
      expect(passwordOf(a)).not.toBe(before);
      expect(evolution.routes().filter((route) => route.startsWith(DELETE))).toHaveLength(1);
    });

    it('prazo da redefinição: ocupação da conexão de 52,5 s no pior caso', async () => {
      const a = await member();
      const name = await linked(a);
      const admin = await administrator();
      evolution.routeStatus.set(`${DELETE}${name}`, 400);
      storage.calls = [];
      storage.accounts.calls = [];
      evolution.calls = [];
      const logout = evolution.hold(LOGOUT);
      const resetting = reset(a, admin);
      await logout.arrived;
      evolution.instances.delete(name);
      await logout.respond();
      expect((await resetting).status).toBe(204);
      // Antes da trava: a conferência da guarda e a busca da conta alvo.
      const stored = storage.calls.length + storage.accounts.calls.length - 2;
      const total = evolution.routes().reduce((sum, route) => {
        if (route.startsWith(STATE)) return sum + TIMEOUTS.state;
        if (route.startsWith(LOGOUT)) return sum + TIMEOUTS.logout;
        return sum + TIMEOUTS.delete;
      }, stored * OPERATION_MS);
      expect(evolution.routes()).toHaveLength(3);
      expect(total).toBe(52_500);
    });
  });

  describe('prazos (FR-019)', () => {
    const timeoutOf = (route: string) => {
      if (route === CREATE) return TIMEOUTS.create;
      if (route.startsWith(STATE)) return TIMEOUTS.state;
      if (route.startsWith(CONNECT)) return TIMEOUTS.connect;
      if (route.startsWith(LOGOUT)) return TIMEOUTS.logout;
      return TIMEOUTS.delete;
    };

    /** Soma dos prazos de tudo o que a operação faz com a conexão ocupada. */
    async function worstCase(operation: () => Promise<{ status: number }>) {
      storage.calls = [];
      storage.accounts.calls = [];
      evolution.calls = [];
      expect((await operation()).status).toBeLessThan(300);
      // A conferência da guarda é feita antes da trava.
      const stored = storage.calls.length + storage.accounts.calls.length - 1;
      return evolution.routes().reduce((sum, route) => sum + timeoutOf(route), stored * OPERATION_MS);
    }

    it('nenhuma operação ocupa a conexão por mais de 55 s', async () => {
      const a = await member();
      await linked(a);
      const renewing = await worstCase(() => pair(a));
      // O pior pareamento que cria: há vínculo a consultar, e a instância dele sumiu.
      evolution.instances.clear();
      const creating = await worstCase(() => pair(a));
      // O pior fim: a remoção responde 400 e o estado precisa ser consultado.
      const { name } = linkOf(a)!;
      evolution.routeStatus.set(`DELETE /instance/delete/${name}`, 400);
      const logout = evolution.hold(LOGOUT);
      const ending = worstCase(() => disconnect(a));
      await logout.arrived;
      evolution.instances.delete(name);
      await logout.respond();
      const disconnecting = await ending;
      expect(evolution.routes()).toHaveLength(3);
      expect([creating, renewing, disconnecting]).toEqual([42_500, 39_000, 52_500]);
      expect(Math.max(creating, renewing, disconnecting)).toBeLessThanOrEqual(55_000);
      expect(LOCK_LIMITS.waitMs).toBe(60_000);
    });
  });
});
