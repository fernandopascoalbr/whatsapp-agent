// Efeito atrasado na integração: um pedido sem resposta no prazo pode ser executado depois, e não
// pode alterar o vínculo que a conta tem então (FR-019, US4.13 a US4.17, SC-005).
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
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
});
