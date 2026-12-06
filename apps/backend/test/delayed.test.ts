// Efeito atrasado na integração: um pedido sem resposta no prazo pode ser executado depois, e não
// pode alterar o vínculo que a conta tem então (FR-019, US4.13 a US4.17, SC-005).
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { TIMEOUTS } from '../src/integrations/evolution/index.js';
import { HEADER, seedAccount, signIn } from './accounts.js';
import { captureOutput, type Capture } from './capture-output.js';
import { FakeEvolution } from './fake-evolution.js';
import { MESSAGE_DATA } from './notice-data.js';
import { FakeStorage } from './fake-storage.js';
import { TEST_SECRETS, testEnv } from './test-env.js';

const QR = 'data:image/png;base64,SENTINELAQR1';
const A = 'sentinela.ana';
const CREATE = 'POST /instance/create';
const CONNECT = 'GET /instance/connect/';
const LOGOUT = 'DELETE /instance/logout/';
const NEW_PASSWORD = 'SENTINELA-senha-redefinida';

const evolution = new FakeEvolution(TEST_SECRETS.EVOLUTION_API_KEY);
const SEND_TIMEOUT = TIMEOUTS.send;
const TIMEOUTS_SEND = (ms: number) => void (TIMEOUTS.send = ms);

describe('efeito atrasado na integração', () => {
  let storage: FakeStorage;
  let app: NestExpressApplication;
  let capture: Capture;

  const start = async () => {
    app = await createApp(testEnv({ EVOLUTION_BASE_URL: evolution.url }), storage);
    await app.init();
  };

  beforeAll(() => evolution.start());
  afterAll(() => evolution.stop());

  beforeEach(async () => {
    evolution.reset();
    storage = new FakeStorage();
    await start();
    capture = captureOutput();
  });

  afterEach(async () => {
    const output = capture.text();
    capture.restore();
    vi.restoreAllMocks();
    TIMEOUTS.send = SEND_TIMEOUT;
    await app.close();
    expect(output).not.toMatch(/sentinela|wa-[0-9a-f]{32}/i);
  });

  async function member() {
    const { id } = await seedAccount(storage, { name: A, role: 'common' });
    return { id, cookie: await signIn(app, A) };
  }

  function call(method: 'get' | 'post' | 'put' | 'delete', path: string, cookie: string, body?: object) {
    const server = request(app.getHttpServer());
    return server[method](path)
      .set(...HEADER)
      .set('cookie', cookie)
      .send(body)
      .then((response) => response);
  }

  const state = (cookie: string) => call('get', '/api/whatsapp/session', cookie);
  const pair = (cookie: string) => call('post', '/api/whatsapp/session/pairing', cookie);
  const disconnect = (cookie: string) => call('delete', '/api/whatsapp/session', cookie);
  const notify = (instance: string) =>
    request(app.getHttpServer())
      .post('/webhooks/evolution')
      .set('x-webhook-secret', TEST_SECRETS.WEBHOOK_SECRET)
      .send({ event: 'messages.upsert', instance, data: MESSAGE_DATA, date_time: 'SENTINELA-HORARIO' });
  const linkOf = (id: string) =>
    structuredClone(storage.connections.list.find((item) => item.accountId === id)?.link);

  /** O vínculo `name` é o vigente da conta, aguardando a leitura do QR code, e o aviso dele conta. */
  async function expectIntact(id: string, cookie: string, name: string) {
    expect(linkOf(id)).toEqual({ name, state: 'linked' });
    expect(evolution.instances.get(name)).toBe('connecting');
    expect((await state(cookie)).body).toEqual({ state: 'connecting' });
    expect((await notify(name)).status).toBe(200);
  }

  describe('US4.13: criação sem resposta no prazo', () => {
    for (const restart of [false, true]) {
      it(`${restart ? 'com reinício do backend' : 'sem reinício'}: o vínculo novo fica intacto e o antigo é recusado`, async () => {
        const a = await member();
        const held = evolution.hold(CREATE);
        const first = pair(a.cookie);
        await held.arrived;
        const { name: old } = linkOf(a.id)!;
        await held.drop();
        expect((await first).status).toBe(503);
        let cookie = a.cookie;
        if (restart) {
          await app.close();
          await start();
          cookie = await signIn(app, A);
        }
        // O vínculo que não terminou de ser criado não é estado nem entrega QR code.
        expect((await state(cookie)).body).toEqual({ state: 'disconnected' });
        const second = await pair(cookie);
        expect(second.body).toEqual({ state: 'connecting', qrCode: QR });
        const { name } = linkOf(a.id)!;
        expect(name).not.toBe(old);
        await held.execute();
        expect(evolution.instances.has(old)).toBe(true);
        await expectIntact(a.id, cookie, name);
        const before = storage.connections.read(a.id).total;
        expect((await notify(old)).status).toBe(404);
        expect(storage.connections.read(a.id).total).toBe(before);
      });
    }
  });

  describe('desconexão sem resposta no prazo', () => {
    it('US4.14: ainda conectada, parear é recusado; executada depois, a conta vê não conectado e pareia', async () => {
      const a = await member();
      await pair(a.cookie);
      const { name } = linkOf(a.id)!;
      evolution.instances.set(name, 'open');
      const held = evolution.hold(LOGOUT);
      const first = disconnect(a.cookie);
      await held.arrived;
      await held.drop();
      expect((await first).status).toBe(503);
      expect(linkOf(a.id)).toEqual({ name, state: 'ending' });
      const refused = await pair(a.cookie);
      expect(refused.status).toBe(409);
      expect(refused.body).toEqual({ error: { code: 'SESSION_ALREADY_CONNECTED' } });
      await held.execute();
      expect((await state(a.cookie)).body).toEqual({ state: 'disconnected' });
      const second = await pair(a.cookie);
      expect(second.body).toEqual({ state: 'connecting', qrCode: QR });
      const fresh = linkOf(a.id)!.name;
      expect(fresh).not.toBe(name);
      await expectIntact(a.id, a.cookie, fresh);
    });

    it('US4.15: não conectada, parear cria outro; executada depois, o vínculo novo fica intacto', async () => {
      const a = await member();
      await pair(a.cookie);
      const { name } = linkOf(a.id)!;
      const held = evolution.hold(LOGOUT);
      const first = disconnect(a.cookie);
      await held.arrived;
      await held.drop();
      expect((await first).status).toBe(503);
      expect((await pair(a.cookie)).status).toBe(200);
      const fresh = linkOf(a.id)!.name;
      expect(fresh).not.toBe(name);
      await held.execute();
      expect(evolution.instances.get(name)).toBe('close');
      await expectIntact(a.id, a.cookie, fresh);
      expect((await notify(name)).status).toBe(404);
    });

    it('resposta perdida (executada, sem resposta) e repetida: conclui', async () => {
      const a = await member();
      await pair(a.cookie);
      const { name } = linkOf(a.id)!;
      const held = evolution.hold(LOGOUT);
      const first = disconnect(a.cookie);
      await held.arrived;
      await held.execute();
      await held.drop();
      expect((await first).status).toBe(503);
      expect(linkOf(a.id)).toEqual({ name, state: 'ending' });
      expect((await disconnect(a.cookie)).status).toBe(204);
      expect(linkOf(a.id)).toBeUndefined();
      expect(evolution.instances.size).toBe(0);
    });
  });

  it('renovação abandonada e executada depois: o vínculo é o mesmo e segue válido', async () => {
    const a = await member();
    await pair(a.cookie);
    const { name } = linkOf(a.id)!;
    const held = evolution.hold(CONNECT);
    const first = pair(a.cookie);
    await held.arrived;
    await held.drop();
    expect((await first).status).toBe(503);
    await held.execute();
    await expectIntact(a.id, a.cookie, name);
    expect((await pair(a.cookie)).body).toEqual({ state: 'connecting', qrCode: QR });
    expect(linkOf(a.id)?.name).toBe(name);
  });

  describe('redefinição concluída e execução atrasada (SC-005)', () => {
    async function resetBy(cookie: string) {
      return call('put', '/api/accounts/password', cookie, { name: A, password: NEW_PASSWORD });
    }

    async function administrator() {
      const { name } = await seedAccount(storage);
      return signIn(app, name);
    }

    it('US4.17: pareamento abandonado: a conta continua sem vínculo e o aviso dele não conta', async () => {
      const a = await member();
      const admin = await administrator();
      const held = evolution.hold(CREATE);
      const first = pair(a.cookie);
      await held.arrived;
      const { name } = linkOf(a.id)!;
      await held.drop();
      expect((await first).status).toBe(503);
      expect((await resetBy(admin)).status).toBe(204);
      await held.execute();
      expect(linkOf(a.id)).toBeUndefined();
      expect(storage.connections.read(a.id).total).toBe(0);
      expect((await notify(name)).status).toBe(404);
      expect(storage.connections.read(a.id).total).toBe(0);
    });

    it('encerramento sem resposta, executado depois: a conta fica sem vínculo e repetir conclui', async () => {
      const a = await member();
      const admin = await administrator();
      await pair(a.cookie);
      const { name } = linkOf(a.id)!;
      const held = evolution.hold(LOGOUT);
      const first = resetBy(admin);
      await held.arrived;
      await held.drop();
      expect((await first).status).toBe(503);
      await held.execute();
      expect((await resetBy(admin)).status).toBe(204);
      expect(linkOf(a.id)).toBeUndefined();
      expect(evolution.instances.has(name)).toBe(false);
      expect((await notify(name)).status).toBe(404);
    });
  });
  describe('resposta manual retida (US4.7, FR-019 da 004)', () => {
    const TEXT = 'SENTINELA-resposta';
    const KEY = '3f2b8c1e-6a4d-4b7e-9c10-0a1b2c3d4e5f';

    /** Conta pareada, com conexão aberta e uma conversa; devolve o vínculo e a conversa. */
    async function ready() {
      const a = await member();
      await pair(a.cookie);
      const { name } = linkOf(a.id)!;
      evolution.instances.set(name, 'open');
      await call('post', '/api/inbox/accept', a.cookie, { version: 1 });
      const scope = storage.connections.scope(a.id)!;
      scope.settings.collectFrom = new Date(0);
      const stored = storage.inbox.collect(
        scope.connection,
        scope.settings,
        true,
        true,
        {
          externalId: 'SENTINELA-entrada',
          fromMe: false,
          rawAt: new Date(Date.now() - 60_000),
          kind: 'text',
          text: 'SENTINELA-oi',
          textTruncated: false,
          mediaBytes: null,
          chat: { kind: 'direct', number: '5511900000001', name: null },
        },
        new Date(),
      );
      expect(stored.stored).toBe(true);
      const id = (await call('get', '/api/inbox/conversations', a.cookie)).body.items[0].id as string;
      return { ...a, name, thread: id, route: `POST /message/sendText/${name}` };
    }

    const reply = (cookie: string, id: string) =>
      call('post', `/api/inbox/conversations/${id}/messages`, cookie, { text: TEXT, key: KEY });
    const platform = () => storage.inbox.saved.filter((item) => item.origin === 'platform');

    it('acesso encerrado antes da resposta: 401 pela regra da 004, sem acionar de novo', async () => {
      const a = await ready();
      const held = evolution.hold(a.route);
      const pending = reply(a.cookie, a.thread);
      await held.arrived;
      expect((await call('delete', '/api/session', a.cookie)).status).toBe(204);
      await held.respond();
      const response = await pending;
      expect(response.status).toBe(401);
      expect(response.body).toEqual({ error: { code: 'UNAUTHORIZED' } });
      expect(evolution.calls.filter((item) => item.path === `/message/sendText/${a.name}`)).toHaveLength(1);
    });

    it('vínculo substituído antes da resposta: a mensagem não fica em vínculo posterior', async () => {
      const a = await ready();
      const held = evolution.hold(a.route);
      const pending = reply(a.cookie, a.thread);
      await held.arrived;
      expect((await disconnect(a.cookie)).status).toBe(204);
      expect((await pair(a.cookie)).status).toBe(200);
      expect(linkOf(a.id)!.name).not.toBe(a.name);
      await held.respond();
      const response = await pending;
      expect(response.status).toBe(409);
      expect(response.body).toEqual({ error: { code: 'SESSION_NOT_CONNECTED' } });
      expect(platform()).toHaveLength(0);
    });

    it('selo mudado antes da resposta: a mensagem não fica em caixa selada nem na nova', async () => {
      const a = await ready();
      const held = evolution.hold(a.route);
      const pending = reply(a.cookie, a.thread);
      await held.arrived;
      storage.connections.sealed(a.id, new Date());
      await held.respond();
      const response = await pending;
      expect(response.status).toBe(409);
      expect(response.body).toEqual({ error: { code: 'SESSION_NOT_CONNECTED' } });
      expect(platform()).toHaveLength(0);
    });

    it('senha redefinida pela gestão antes da resposta: 401 e nenhuma mensagem guardada', async () => {
      const a = await ready();
      const { name } = await seedAccount(storage);
      const admin = await signIn(app, name);
      const held = evolution.hold(a.route);
      const pending = reply(a.cookie, a.thread);
      await held.arrived;
      expect((await call('put', '/api/accounts/password', admin, { name: A, password: NEW_PASSWORD })).status).toBe(204);
      await held.respond();
      expect((await pending).status).toBe(401);
      expect(platform()).toHaveLength(0);
      expect(storage.connections.scope(a.id)!.settings.seal).toBe(1);
    });

    it('pedido abandonado e executado depois: a linha fica sem confirmação, sem reenvio', async () => {
      const a = await ready();
      const held = evolution.hold(a.route);
      TIMEOUTS_SEND(50);
      const response = await reply(a.cookie, a.thread);
      expect(response.body.send).toEqual({ state: 'unconfirmed' });
      await held.execute();
      expect(platform()).toMatchObject([{ sendState: 'unconfirmed', externalId: null }]);
    });
  });
});
