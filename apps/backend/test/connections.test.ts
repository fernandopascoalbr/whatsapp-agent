// A conexão de cada conta, pela API (US1; contracts/http-api.md e contracts/evolution.md).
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

const QR_1 = 'data:image/png;base64,SENTINELAQR1';
const LINK_NAME = /^wa-[0-9a-f]{32}$/;
const CREATE = 'POST /instance/create';
const EMPTY = { total: 0, lastReceivedAt: null, types: {} };
const A = 'sentinela.ana';
const B = 'sentinela.bia';

const evolution = new FakeEvolution(TEST_SECRETS.EVOLUTION_API_KEY);
const ORIGINAL = { ...TIMEOUTS };

describe('conexão por conta', () => {
  let storage: FakeStorage;
  let app: NestExpressApplication;
  let capture: Capture;

  beforeAll(() => evolution.start());
  afterAll(() => evolution.stop());

  beforeEach(async () => {
    evolution.reset();
    storage = new FakeStorage();
    app = await createApp(testEnv({ EVOLUTION_BASE_URL: evolution.url }), storage);
    await app.init();
    capture = captureOutput();
  });

  afterEach(async () => {
    const output = capture.text();
    capture.restore();
    Object.assign(TIMEOUTS, ORIGINAL);
    await app.close();
    expect(output).not.toMatch(/sentinela|wa-[0-9a-f]{32}/i);
  });

  /** Conta sem conexão alguma: o que a semente do administrador preserva é descartado. */
  async function member(name: string = A, role: 'common' | 'administrator' = 'common') {
    const { id } = await seedAccount(storage, { name, role });
    storage.connections.list = storage.connections.list.filter(
      (connection) => connection.accountId !== id && connection.accountId !== null,
    );
    return { id, cookie: await signIn(app, name) };
  }

  /** Conta com a sessão preservada da 003. */
  async function preserved(state?: string) {
    const account = await member(A, 'administrator');
    storage.connections.administratorCreated(account.id);
    if (state) evolution.instances.set('operator', state);
    return account;
  }

  async function call(method: 'get' | 'post' | 'delete', path: string, cookie: string) {
    const server = request(app.getHttpServer());
    const response = await server[method](path)
      .set(...HEADER)
      .set('cookie', cookie);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.text).not.toMatch(/SENTINELA-(CORPO|PERFIL|TOKEN)|00000000000/);
    return response;
  }

  type Member = { id: string; cookie: string };
  const state = async ({ cookie }: Member) =>
    (await call('get', '/api/whatsapp/session', cookie)).body.state as string;
  const pair = ({ cookie }: Member) => call('post', '/api/whatsapp/session/pairing', cookie);
  const disconnect = ({ cookie }: Member) => call('delete', '/api/whatsapp/session', cookie);
  const notices = async ({ cookie }: Member) =>
    (await call('get', '/api/whatsapp/notices', cookie)).body;

  const notify = (instance: string) =>
    request(app.getHttpServer())
      .post('/webhooks/evolution')
      .set('x-webhook-secret', TEST_SECRETS.WEBHOOK_SECRET)
      .send({ event: 'messages.upsert', instance, data: MESSAGE_DATA, date_time: 'SENTINELA-HORARIO' });

  const connectionOf = ({ id }: Member) =>
    storage.connections.list.find((connection) => connection.accountId === id);
  const linkOf = (account: Member) => connectionOf(account)?.link;
  const nameOf = (account: Member) => linkOf(account)!.name;

  /** Pareia e simula a leitura do QR code pelo celular. */
  async function connected(account: Member) {
    expect((await pair(account)).status).toBe(200);
    const name = nameOf(account);
    evolution.instances.set(name, 'open');
    return name;
  }

  async function expectError(pending: ReturnType<typeof call>, status: number, code: string) {
    const response = await pending;
    expect(response.status).toBe(status);
    expect(response.body).toEqual({ error: { code } });
  }

  it('US1.1: sem vínculo mostra não conectado e registro vazio, sem acionar', async () => {
    const a = await member();
    expect(await state(a)).toBe('disconnected');
    expect(await notices(a)).toEqual(EMPTY);
    expect(evolution.routes()).toEqual(['GET /instance/fetchInstances']);
  });

  it('US1.2: parear cria uma instância de nome aleatório e entrega o QR code dela', async () => {
    const a = await member();
    const response = await pair(a);
    expect(response.body).toEqual({ state: 'connecting', qrCode: QR_1 });
    const name = nameOf(a);
    expect(name).toMatch(LINK_NAME);
    expect(name.toLowerCase()).not.toContain('ana');
    expect(linkOf(a)).toEqual({ name, state: 'linked' });
    expect(evolution.triggers()).toEqual([CREATE]);
    expect(evolution.calls[0]?.body).toMatchObject({ instanceName: name });
    expect(await state(a)).toBe('connecting');
    evolution.instances.set(name, 'open');
    expect(await state(a)).toBe('connected');
  });

  it('a intenção de criar é gravada antes de a integração ser acionada', async () => {
    const a = await member();
    const held = evolution.hold(CREATE);
    const pending = pair(a);
    await held.arrived;
    expect(linkOf(a)?.state).toBe('creating');
    expect(evolution.calls.at(-1)?.body).toMatchObject({ instanceName: nameOf(a) });
    await held.respond();
    expect((await pending).status).toBe(200);
    expect(linkOf(a)?.state).toBe('linked');
  });

  it('US1.3: conta conectada não tem o vínculo substituído', async () => {
    const a = await member();
    const name = await connected(a);
    evolution.calls = [];
    await expectError(pair(a), 409, 'SESSION_ALREADY_CONNECTED');
    expect(evolution.triggers()).toEqual([]);
    expect(nameOf(a)).toBe(name);
  });

  it('renovar o QR code reutiliza o nome', async () => {
    const a = await member();
    await pair(a);
    const name = nameOf(a);
    for (const raw of ['connecting', 'close']) {
      evolution.instances.set(name, raw);
      evolution.calls = [];
      expect((await pair(a)).body).toEqual({ state: 'connecting', qrCode: QR_1 });
      expect(evolution.triggers()).toEqual([`GET /instance/connect/${name}`]);
      expect(linkOf(a)).toEqual({ name, state: 'linked' });
    }
  });

  it('US1.4: desconectar encerra o vínculo, mantém o registro e permite parear de novo', async () => {
    const a = await member();
    const name = await connected(a);
    expect((await notify(name)).status).toBe(200);
    evolution.calls = [];
    expect((await disconnect(a)).status).toBe(204);
    expect(evolution.triggers()).toEqual([
      `DELETE /instance/logout/${name}`,
      `DELETE /instance/delete/${name}`,
    ]);
    expect(linkOf(a)).toBeUndefined();
    expect(await state(a)).toBe('disconnected');
    expect((await notices(a)).total).toBe(1);
    expect((await notify(name)).status).toBe(404);

    const connection = connectionOf(a);
    await pair(a);
    expect(nameOf(a)).not.toBe(name);
    expect(connectionOf(a)).toBe(connection);
    expect(storage.connections.list).toHaveLength(1);
    expect((await notices(a)).total).toBe(1);
  });

  it('US1.5: várias conectadas; o aviso muda somente o registro da dona', async () => {
    const a = await member();
    const b = await member(B);
    const [first, second] = [await connected(a), await connected(b)];
    expect(first).not.toBe(second);
    expect((await notify(first)).status).toBe(200);
    expect((await notices(a)).total).toBe(1);
    expect(await notices(b)).toEqual(EMPTY);
    expect([await state(a), await state(b)]).toEqual(['connected', 'connected']);
  });

  it('US1.6: vínculo removido pelo celular aparece como não conectado e é renovado', async () => {
    const a = await member();
    const b = await member(B);
    const name = await connected(a);
    const other = await connected(b);
    evolution.instances.set(name, 'close');
    expect(await state(a)).toBe('disconnected');
    expect((await pair(a)).status).toBe(200);
    expect(nameOf(a)).toBe(name);
    expect(nameOf(b)).toBe(other);
    expect(await state(b)).toBe('connected');
  });

  it('US1.6: instância perdida na integração é substituída por um nome novo', async () => {
    const a = await member();
    const b = await member(B);
    const name = await connected(a);
    const other = await connected(b);
    evolution.instances.delete(name);
    expect(await state(a)).toBe('disconnected');
    expect((await pair(a)).status).toBe(200);
    expect(nameOf(a)).toMatch(LINK_NAME);
    expect(nameOf(a)).not.toBe(name);
    expect(nameOf(b)).toBe(other);
    expect(await state(b)).toBe('connected');
  });

  it('desconexão sem confirmação: o vínculo visado continua, e o novo pareamento o substitui', async () => {
    const a = await member();
    const name = await connected(a);
    evolution.routeStatus.set(`DELETE /instance/logout/${name}`, 500);
    await expectError(disconnect(a), 503, 'INTEGRATION_UNAVAILABLE');
    expect(linkOf(a)).toEqual({ name, state: 'ending' });
    expect(await state(a)).toBe('connected');
    expect((await notify(name)).status).toBe(200);
    await expectError(pair(a), 409, 'SESSION_ALREADY_CONNECTED');

    // Não conectado: o pareamento cria sempre uma instância nova (O5).
    evolution.instances.set(name, 'close');
    evolution.routeStatus.clear();
    evolution.calls = [];
    expect((await pair(a)).status).toBe(200);
    expect(evolution.triggers()).toEqual([CREATE]);
    expect(nameOf(a)).not.toBe(name);
    expect(linkOf(a)?.state).toBe('linked');
  });

  it('delete 400 não confirmado deixa o vínculo em encerramento; repetir conclui', async () => {
    const a = await member();
    const name = await connected(a);
    evolution.routeStatus.set(`DELETE /instance/delete/${name}`, 400);
    await expectError(disconnect(a), 503, 'INTEGRATION_UNAVAILABLE');
    expect(linkOf(a)).toEqual({ name, state: 'ending' });
    evolution.routeStatus.clear();
    expect((await disconnect(a)).status).toBe(204);
    expect(linkOf(a)).toBeUndefined();
  });

  it('desconectar sem vínculo: 204 com a integração respondendo, 503 sem ela, sem acionar', async () => {
    const a = await member();
    expect((await disconnect(a)).status).toBe(204);
    evolution.forcedStatus = 500;
    await expectError(disconnect(a), 503, 'INTEGRATION_UNAVAILABLE');
    expect(evolution.triggers()).toEqual([]);
  });

  describe('sessão preservada (`operator`)', () => {
    it('é consultada e renovada sem trocar de nome', async () => {
      const a = await preserved('open');
      expect(await state(a)).toBe('connected');
      await expectError(pair(a), 409, 'SESSION_ALREADY_CONNECTED');
      evolution.instances.set('operator', 'close');
      expect((await pair(a)).status).toBe(200);
      expect(evolution.triggers()).toEqual(['GET /instance/connect/operator']);
      expect(linkOf(a)).toEqual({ name: 'operator', state: 'linked' });
    });

    it('é desconectada pelo próprio nome; o pareamento seguinte usa um nome novo', async () => {
      const a = await preserved('open');
      expect((await disconnect(a)).status).toBe(204);
      expect(evolution.triggers()).toEqual([
        'DELETE /instance/logout/operator',
        'DELETE /instance/delete/operator',
      ]);
      await pair(a);
      expect(nameOf(a)).toMatch(LINK_NAME);
    });

    it('sem instância na integração: não conectado, e parear nunca recria `operator`', async () => {
      const a = await preserved();
      expect(await state(a)).toBe('disconnected');
      await pair(a);
      expect(nameOf(a)).toMatch(LINK_NAME);
      expect([...evolution.instances.keys()]).toEqual([nameOf(a)]);
    });
  });

  it('integração indisponível: estado indisponível, 503 e nenhum vínculo encerrado ou criado', async () => {
    const a = await member();
    const b = await member(B);
    const name = await connected(a);
    await evolution.stop();
    for (const account of [a, b]) {
      expect(await state(account)).toBe('integration_unavailable');
      await expectError(pair(account), 503, 'INTEGRATION_UNAVAILABLE');
    }
    await expectError(disconnect(b), 503, 'INTEGRATION_UNAVAILABLE');
    expect(linkOf(a)).toEqual({ name, state: 'linked' });
    expect(linkOf(b)).toBeUndefined();
    await evolution.start();
    expect(await state(a)).toBe('connected');
  });

  it('criação recusada pela integração não deixa vínculo', async () => {
    const a = await member();
    evolution.routeStatus.set(CREATE, 500);
    await expectError(pair(a), 503, 'INTEGRATION_UNAVAILABLE');
    expect(linkOf(a)).toBeUndefined();
    evolution.routeStatus.clear();
    expect((await pair(a)).status).toBe(200);
  });

  it('sem armazenamento: 503 nas operações e nos avisos, sem chamar a integração', async () => {
    const a = await member();
    storage.available = false;
    for (const pending of [pair(a), disconnect(a), call('get', '/api/whatsapp/session', a.cookie)]) {
      await expectError(pending, 503, 'STORAGE_UNAVAILABLE');
    }
    expect((await notify('operator')).status).toBe(503);
    expect(evolution.calls).toEqual([]);
  });

  it('armazenamento que cai depois do acesso conferido: 503, sem acionar', async () => {
    const a = await member();
    vi.spyOn(storage.connections, 'beginLink').mockImplementationOnce(async () => {
      storage.available = false;
      return storage.connections.findLink(a.id).then(() => true);
    });
    await expectError(pair(a), 503, 'STORAGE_UNAVAILABLE');
    expect(evolution.triggers()).toEqual([]);
  });

  describe('avisos durante a criação', () => {
    it('com a criação pendente são contados na conta certa; abandonada, são recusados', async () => {
      const a = await member();
      const b = await member(B);
      const held = evolution.hold(CREATE);
      const pending = pair(a);
      await held.arrived;
      const name = nameOf(a);
      expect((await notify(name)).status).toBe(200);
      expect((await notices(a)).total).toBe(1);
      expect(await notices(b)).toEqual(EMPTY);

      await held.drop();
      await expectError(pending, 503, 'INTEGRATION_UNAVAILABLE');
      expect(linkOf(a)).toBeUndefined();
      expect((await notify(name)).status).toBe(404);
      expect((await notices(a)).total).toBe(1);
    });

    it('abandonada sem conseguir limpar o vínculo, ele não vale', async () => {
      const a = await member();
      TIMEOUTS.create = 100;
      const held = evolution.hold(CREATE);
      vi.spyOn(storage.connections, 'clearLink').mockRejectedValueOnce(new Error('SENTINELA'));
      await expectError(pair(a), 503, 'INTEGRATION_UNAVAILABLE');
      await held.execute();
      const name = nameOf(a);
      expect(linkOf(a)?.state).toBe('creating');
      expect((await notify(name)).status).toBe(404);
      expect(await state(a)).toBe('disconnected');
      await pair(a);
      expect(nameOf(a)).not.toBe(name);
    });
  });
});
