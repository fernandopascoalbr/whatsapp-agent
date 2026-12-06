import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/shared/config.js';
import { EvolutionClient, IntegrationError, TIMEOUTS } from '../src/integrations/evolution/index.js';
import { signedIn } from './accounts.js';
import { captureOutput, type Capture } from './capture-output.js';
import { FakeEvolution } from './fake-evolution.js';
import { FakeStorage } from './fake-storage.js';
import { TEST_SECRETS, testEnv } from './test-env.js';

const QR_1 = 'data:image/png;base64,SENTINELAQR1';
const QR_2 = 'data:image/png;base64,SENTINELAQR2';

const createBody = (instanceName: string) => ({
  instanceName,
  integration: 'WHATSAPP-BAILEYS',
  qrcode: true,
  groupsIgnore: false,
  alwaysOnline: false,
  readMessages: false,
  readStatus: false,
  syncFullHistory: false,
  webhook: {
    url: 'http://backend:3000/webhooks/evolution',
    byEvents: false,
    base64: true,
    headers: { 'x-webhook-secret': TEST_SECRETS.WEBHOOK_SECRET },
    events: ['MESSAGES_UPSERT', 'CONNECTION_UPDATE'],
  },
});

const GROUP = '120363000000000001@g.us';

const ORIGINAL = { ...TIMEOUTS };

const STATE = 'GET /instance/connectionState/operator';
const CONNECT = 'GET /instance/connect/operator';
const LOGOUT = 'DELETE /instance/logout/operator';
const DELETE = 'DELETE /instance/delete/operator';

const evolution = new FakeEvolution(TEST_SECRETS.EVOLUTION_API_KEY);

beforeAll(() => evolution.start());
afterAll(() => evolution.stop());
beforeEach(() => evolution.reset());

describe('cliente da Evolution: instâncias', () => {
  const NAME = `wa-${'b'.repeat(32)}`;
  const OTHER = `wa-${'c'.repeat(32)}`;
  let client: EvolutionClient;

  beforeEach(() => {
    client = new EvolutionClient(loadConfig(testEnv({ EVOLUTION_BASE_URL: evolution.url })));
  });
  afterEach(() => {
    Object.assign(TIMEOUTS, ORIGINAL);
    vi.restoreAllMocks();
  });

  for (const [raw, expected] of [
    ['open', 'open'],
    ['connecting', 'connecting'],
    ['close', 'closed'],
    ['outro', 'closed'],
    [undefined, 'missing'],
  ] as const) {
    it(`estado ${raw ?? '404'} → ${expected}`, async () => {
      if (raw) evolution.instances.set(NAME, raw);
      evolution.instances.set(OTHER, 'open');
      expect(await client.instanceState(NAME)).toBe(expected);
      expect(evolution.routes()).toEqual([`GET /instance/connectionState/${NAME}`]);
    });
  }

  for (const status of [400, 401, 403, 500, 503]) {
    it(`estado com status ${status} → integração indisponível, sem detalhes`, async () => {
      evolution.forcedStatus = status;
      const error = await client.instanceState(NAME).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(IntegrationError);
      expect(String((error as Error).message)).not.toContain('SENTINELA');
    });
  }

  it('erro de rede → integração indisponível', async () => {
    await evolution.stop();
    await expect(client.instanceState(NAME)).rejects.toBeInstanceOf(IntegrationError);
    await expect(client.listInstances()).rejects.toBeInstanceOf(IntegrationError);
    await evolution.start();
  });

  it('cria com o corpo exato do contrato, no nome pedido, e devolve o QR', async () => {
    expect(await client.createInstance(NAME)).toBe(QR_1);
    expect(evolution.calls).toEqual([
      {
        method: 'POST',
        path: '/instance/create',
        apikey: TEST_SECRETS.EVOLUTION_API_KEY,
        body: createBody(NAME),
      },
    ]);
    await expect(client.createInstance(NAME)).rejects.toBeInstanceOf(IntegrationError);
  });

  it('connect sem QR, ou com algo que não é imagem PNG embutida → null', async () => {
    evolution.instances.set(NAME, 'close');
    for (const value of [null, 'http://SENTINELA', 'SENTINELA']) {
      evolution.qrCode = value;
      expect(await client.connectInstance(NAME)).toBeNull();
    }
    await expect(client.connectInstance(OTHER)).rejects.toBeInstanceOf(IntegrationError);
  });

  it('a listagem devolve somente os nomes', async () => {
    expect(await client.listInstances()).toEqual([]);
    evolution.instances.set('operator', 'open').set(NAME, 'close');
    expect(await client.listInstances()).toEqual(['operator', NAME]);
  });

  it('listagem que não é lista → integração indisponível', async () => {
    const held = evolution.hold('GET /instance/fetchInstances');
    evolution.forcedStatus = 200;
    const listed = client.listInstances();
    const refused = expect(listed).rejects.toBeInstanceOf(IntegrationError);
    await held.respond();
    await refused;
  });

  it('logout aceita 2xx, 400 e 404; o resto fica sem confirmação', async () => {
    evolution.instances.set(NAME, 'open');
    await expect(client.logoutInstance(NAME)).resolves.toBeUndefined();
    // Vínculo removido pelo celular: a instância fica, não conectada (O7).
    await expect(client.logoutInstance(NAME)).resolves.toBeUndefined();
    await expect(client.logoutInstance(OTHER)).resolves.toBeUndefined();
    evolution.routeStatus.set(`DELETE /instance/logout/${NAME}`, 500);
    await expect(client.logoutInstance(NAME)).rejects.toBeInstanceOf(IntegrationError);
  });

  it('delete aceita 2xx e 404', async () => {
    evolution.instances.set(NAME, 'close').set(OTHER, 'open');
    await expect(client.deleteInstance(NAME)).resolves.toBeUndefined();
    await expect(client.deleteInstance(NAME)).resolves.toBeUndefined();
    expect([...evolution.instances.keys()]).toEqual([OTHER]);
  });

  it('delete 400 só confirma se o estado em seguida for 404', async () => {
    evolution.routeStatus.set(`DELETE /instance/delete/${NAME}`, 400);
    await expect(client.deleteInstance(NAME)).resolves.toBeUndefined();
    expect(evolution.routes()).toEqual([
      `DELETE /instance/delete/${NAME}`,
      `GET /instance/connectionState/${NAME}`,
    ]);
    evolution.instances.set(NAME, 'close');
    await expect(client.deleteInstance(NAME)).rejects.toBeInstanceOf(IntegrationError);
    // Sem conseguir consultar, também não há confirmação.
    evolution.routeStatus.set(`GET /instance/connectionState/${NAME}`, 500);
    await expect(client.deleteInstance(NAME)).rejects.toBeInstanceOf(IntegrationError);
  });

  it('delete com outra falha não consulta nem confirma', async () => {
    evolution.routeStatus.set('DELETE /instance/delete/', 500);
    await expect(client.deleteInstance(NAME)).rejects.toBeInstanceOf(IntegrationError);
    expect(evolution.routes()).toEqual([`DELETE /instance/delete/${NAME}`]);
  });

  it('usa os prazos do contrato', async () => {
    expect(ORIGINAL).toEqual({
      availability: 3000,
      list: 5000,
      state: 5000,
      create: 20_000,
      connect: 20_000,
      logout: 15_000,
      delete: 15_000,
      group: 3000,
      send: 20_000,
    });
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    await client.checkAvailability();
    await client.listInstances();
    await client.createInstance(NAME);
    await client.instanceState(NAME);
    await client.connectInstance(NAME);
    await client.logoutInstance(NAME);
    await client.deleteInstance(NAME);
    await client.groupSubject(NAME, GROUP);
    await client.sendText(NAME, '5511900000001', 'oi');
    expect(timeout.mock.calls.map(([ms]) => ms)).toEqual([
      3000, 5000, 20000, 5000, 20000, 15000, 15000, 3000, 20000,
    ]);
  });

  it('criação pede grupos e imagens em base64, como no contrato', async () => {
    await client.createInstance(NAME);
    expect(evolution.createBody).toMatchObject({
      groupsIgnore: false,
      webhook: { base64: true },
    });
  });

  describe('nome do grupo', () => {
    const route = `GET /group/findGroupInfos/${NAME}?groupJid=${encodeURIComponent(GROUP)}`;

    it('lê somente o subject', async () => {
      evolution.groups.set(GROUP, 'SENTINELA-GRUPO');
      expect(await client.groupSubject(NAME, GROUP)).toBe('SENTINELA-GRUPO');
      expect(evolution.routes()).toEqual([route]);
    });

    it.each([
      ['grupo desconhecido (404)', () => {}],
      ['subject que não é texto', () => evolution.groups.set(GROUP, { x: 1 })],
      ['subject vazio', () => evolution.groups.set(GROUP, '  ')],
      ['erro do servidor', () => evolution.routeStatus.set('GET /group/', 500)],
    ])('%s: sem nome e sem repassar a resposta', async (_name, arrange) => {
      arrange();
      expect(await client.groupSubject(NAME, GROUP)).toBeNull();
    });

    it('prazo de 3 s esgotado: sem nome', async () => {
      TIMEOUTS.group = 50;
      evolution.groups.set(GROUP, 'SENTINELA-GRUPO');
      evolution.hold(route);
      expect(await client.groupSubject(NAME, GROUP)).toBeNull();
    });

    it('integração fora: sem nome', async () => {
      await evolution.stop();
      try {
        expect(await client.groupSubject(NAME, GROUP)).toBeNull();
      } finally {
        await evolution.start();
      }
    });
  });

  describe('envio de texto', () => {
    const route = `POST /message/sendText/${NAME}`;
    const NUMBER = '5511900000001';

    it('envia número e texto e lê somente key.id', async () => {
      expect(await client.sendText(NAME, NUMBER, 'SENTINELA-texto')).toEqual({ outcome: 'sent', id: 'SENTINELA-ENVIO-1' });
      expect(evolution.calls).toMatchObject([{ method: 'POST', path: `/message/sendText/${NAME}`, body: { number: NUMBER, text: 'SENTINELA-texto' } }]);
    });

    it('4xx é recusa', async () => {
      evolution.routeStatus.set('POST /message/', 400);
      expect(await client.sendText(NAME, NUMBER, 'oi')).toEqual({ outcome: 'failed', error: 'REJECTED' });
    });

    it('5xx deixa sem confirmação', async () => {
      evolution.routeStatus.set('POST /message/', 502);
      expect(await client.sendText(NAME, NUMBER, 'oi')).toEqual({ outcome: 'unconfirmed' });
    });

    it('prazo esgotado deixa sem confirmação e o pedido ainda pode ser executado', async () => {
      TIMEOUTS.send = 50;
      const held = evolution.hold(route);
      expect(await client.sendText(NAME, NUMBER, 'oi')).toEqual({ outcome: 'unconfirmed' });
      await held.execute();
    });

    it('ligação derrubada depois do pedido: sem confirmação', async () => {
      const held = evolution.hold(route);
      const result = client.sendText(NAME, NUMBER, 'oi');
      await held.arrived;
      await held.drop();
      expect(await result).toEqual({ outcome: 'unconfirmed' });
    });

    it.each([
      ['sem key.id', {}],
      ['key.id que não é texto', { key: { id: 7 } }],
      ['key.id com mais de 128 caracteres', { key: { id: 'x'.repeat(129) } }],
    ])('resposta %s: sem confirmação', async (_name, body) => {
      const original = globalThis.fetch;
      vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json(body, { status: 201 }));
      try {
        expect(await client.sendText(NAME, NUMBER, 'oi')).toEqual({ outcome: 'unconfirmed' });
      } finally {
        globalThis.fetch = original;
      }
    });

    it('integração fora antes da resposta: indisponível', async () => {
      await evolution.stop();
      try {
        expect(await client.sendText(NAME, NUMBER, 'oi')).toEqual({ outcome: 'failed', error: 'INTEGRATION_UNAVAILABLE' });
      } finally {
        await evolution.start();
      }
    });
  });

  it('envio de texto falso responde com key.id', async () => {
    const response = await fetch(`${evolution.url}/message/sendText/${NAME}`, {
      method: 'POST',
      headers: { apikey: TEST_SECRETS.EVOLUTION_API_KEY, 'content-type': 'application/json' },
      body: JSON.stringify({ number: '5511900000001', text: 'oi' }),
    });
    expect(((await response.json()) as { key: { id: string } }).key.id).toMatch(/^SENTINELA-ENVIO-/);
  });

  it('prazo esgotado: o pedido fica sem confirmação e ainda pode ser executado depois', async () => {
    TIMEOUTS.create = 50;
    const held = evolution.hold('POST /instance/create');
    await expect(client.createInstance(NAME)).rejects.toBeInstanceOf(IntegrationError);
    expect(evolution.instances.has(NAME)).toBe(false);
    await held.execute();
    expect(evolution.instances.get(NAME)).toBe('connecting');
  });
});

describe('sessão de WhatsApp pela API', () => {
  const storage = new FakeStorage();
  let app: NestExpressApplication;
  let cookie: string;
  let capture: Capture;

  beforeAll(async () => {
    app = await createApp(testEnv({ EVOLUTION_BASE_URL: evolution.url }), storage);
    await app.init();
    cookie = await signedIn(app, storage);
  });
  afterAll(() => app.close());

  beforeEach(() => {
    capture = captureOutput();
    // Cada caso começa com a sessão preservada como vínculo do administrador.
    storage.connections.list[0]!.link = { name: 'operator', state: 'linked' };
  });
  afterEach(() => {
    const output = capture.text();
    capture.restore();
    expect(output).not.toContain('SENTINELA');
  });

  async function call(method: 'get' | 'post' | 'delete', path = '') {
    const agent = request(app.getHttpServer());
    const response = await agent[method](`/api/whatsapp/session${path}`)
      .set('cookie', cookie)
      .set('x-requested-with', 'whatsapp-agent');
    expect(response.headers['cache-control']).toBe('no-store');
    // Nada do que a Evolution responde é repassado.
    expect(response.text).not.toContain('SENTINELA-CORPO');
    return response;
  }

  const state = () => call('get');
  const pair = () => call('post', '/pairing');
  const disconnect = () => call('delete');

  for (const [raw, expected] of [
    ['open', 'connected'],
    ['connecting', 'connecting'],
    ['close', 'disconnected'],
    ['outro', 'disconnected'],
    [undefined, 'disconnected'],
  ] as const) {
    it(`estado ${raw ?? '404'} → ${expected}`, async () => {
      if (raw) evolution.instances.set('operator', raw);
      const response = await state();
      expect(response.status).toBe(200);
      expect(response.body).toEqual({ state: expected });
    });
  }

  for (const status of [401, 403, 500]) {
    it(`Evolution com ${status}: estado indisponível; parear e desconectar → 503`, async () => {
      evolution.forcedStatus = status;
      expect((await state()).body).toEqual({ state: 'integration_unavailable' });
      for (const response of [await pair(), await disconnect()]) {
        expect(response.status).toBe(503);
        expect(response.body).toEqual({ error: { code: 'INTEGRATION_UNAVAILABLE' } });
      }
    });
  }

  it('Evolution parada: estado indisponível e 503', async () => {
    await evolution.stop();
    expect((await state()).body).toEqual({ state: 'integration_unavailable' });
    expect((await pair()).status).toBe(503);
    await evolution.start();
    expect((await state()).body).toEqual({ state: 'disconnected' });
  });

  it('já conectado → 409 sem nenhuma chamada que altere a sessão', async () => {
    evolution.instances.set('operator', 'open');
    const response = await pair();
    expect(response.status).toBe(409);
    expect(response.body).toEqual({ error: { code: 'SESSION_ALREADY_CONNECTED' } });
    expect(evolution.routes()).toEqual([STATE]);
  });

  it('durante o pareamento devolve o QR vigente e um novo depois que expira', async () => {
    evolution.instances.set('operator', 'connecting');
    expect((await pair()).body).toEqual({ state: 'connecting', qrCode: QR_1 });
    evolution.qrCode = QR_2;
    expect((await pair()).body).toEqual({ state: 'connecting', qrCode: QR_2 });
    expect(evolution.triggers()).toEqual([CONNECT, CONNECT]);
  });

  it('close com sessão restaurável: reconecta sem QR e sem recriar', async () => {
    evolution.instances.set('operator', 'close');
    evolution.connectRestores = true;
    expect((await pair()).body).toEqual({ state: 'connecting', qrCode: null });
    expect(evolution.routes()).toEqual([STATE, CONNECT]);
    expect((await state()).body).toEqual({ state: 'connected' });
  });

  it('close sem QR responde qrCode nulo e nunca apaga a instância', async () => {
    evolution.instances.set('operator', 'close');
    evolution.qrCode = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      expect((await pair()).body).toEqual({ state: 'connecting', qrCode: null });
    }
    expect(evolution.routes().filter((route) => route.startsWith('DELETE'))).toEqual([]);
    expect(evolution.routes()).not.toContain('POST /instance/create');
  });

  it('uma falha não trava a fila de operações', async () => {
    evolution.instances.set('operator', 'close');
    evolution.routeStatus.set(CONNECT, 500);
    expect((await pair()).status).toBe(503);
    evolution.routeStatus.clear();
    expect((await pair()).status).toBe(200);
  });

  it('sem armazenamento não há como autorizar: sessão e pareamento → 503, sem efeito', async () => {
    storage.available = false;
    for (const response of [await state(), await pair(), await disconnect()]) {
      expect(response.status).toBe(503);
      expect(response.body).toEqual({ error: { code: 'STORAGE_UNAVAILABLE' } });
    }
    expect(evolution.calls).toEqual([]);
    storage.available = true;
  });

  it('desconectar faz logout e delete', async () => {
    evolution.instances.set('operator', 'open');
    const response = await disconnect();
    expect(response.status).toBe(204);
    expect(evolution.routes()).toEqual([LOGOUT, DELETE]);
    expect((await state()).body).toEqual({ state: 'disconnected' });
  });

  for (const [name, raw] of [
    ['sem instância (404)', undefined],
    ['instância fechada (400 no logout)', 'close'],
  ] as const) {
    it(`desconectar ${name} → 204`, async () => {
      if (raw) evolution.instances.set('operator', raw);
      expect((await disconnect()).status).toBe(204);
      expect(evolution.routes()).toEqual([LOGOUT, DELETE]);
    });
  }
});
