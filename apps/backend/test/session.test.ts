import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/shared/config.js';
import { EvolutionClient, IntegrationError } from '../src/integrations/evolution/index.js';
import { signedIn } from './accounts.js';
import { captureOutput, type Capture } from './capture-output.js';
import { FakeEvolution } from './fake-evolution.js';
import { FakeStorage } from './fake-storage.js';
import { TEST_SECRETS, testEnv } from './test-env.js';

const QR_1 = 'data:image/png;base64,SENTINELAQR1';
const QR_2 = 'data:image/png;base64,SENTINELAQR2';

const CREATE_BODY = {
  instanceName: 'operator',
  integration: 'WHATSAPP-BAILEYS',
  qrcode: true,
  groupsIgnore: true,
  alwaysOnline: false,
  readMessages: false,
  readStatus: false,
  syncFullHistory: false,
  webhook: {
    url: 'http://backend:3000/webhooks/evolution',
    byEvents: false,
    base64: false,
    headers: { 'x-webhook-secret': TEST_SECRETS.WEBHOOK_SECRET },
    events: ['MESSAGES_UPSERT', 'CONNECTION_UPDATE'],
  },
};

const STATE = 'GET /instance/connectionState/operator';
const CREATE = 'POST /instance/create';
const CONNECT = 'GET /instance/connect/operator';
const LOGOUT = 'DELETE /instance/logout/operator';
const DELETE = 'DELETE /instance/delete/operator';

const evolution = new FakeEvolution(TEST_SECRETS.EVOLUTION_API_KEY);

beforeAll(() => evolution.start());
afterAll(() => evolution.stop());
beforeEach(() => evolution.reset());

describe('cliente da Evolution: sessão', () => {
  let client: EvolutionClient;

  beforeEach(() => {
    client = new EvolutionClient(loadConfig(testEnv({ EVOLUTION_BASE_URL: evolution.url })));
  });
  afterEach(() => vi.restoreAllMocks());

  for (const [raw, expected] of [
    ['open', 'open'],
    ['connecting', 'connecting'],
    ['close', 'closed'],
    ['outro', 'closed'],
    [undefined, 'missing'],
  ] as const) {
    it(`estado ${raw ?? '404'} → ${expected}`, async () => {
      evolution.instanceState = raw;
      expect(await client.instanceState()).toBe(expected);
    });
  }

  for (const status of [400, 401, 403, 500, 503]) {
    it(`estado com status ${status} → integração indisponível, sem detalhes`, async () => {
      evolution.forcedStatus = status;
      const error = await client.instanceState().catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(IntegrationError);
      expect(String((error as Error).message)).not.toContain('SENTINELA');
    });
  }

  it('erro de rede → integração indisponível', async () => {
    await evolution.stop();
    await expect(client.instanceState()).rejects.toBeInstanceOf(IntegrationError);
    await evolution.start();
  });

  it('cria com o corpo exato do contrato e devolve o QR', async () => {
    expect(await client.createInstance()).toBe(QR_1);
    expect(evolution.calls).toEqual([
      { method: 'POST', path: '/instance/create', apikey: TEST_SECRETS.EVOLUTION_API_KEY, body: CREATE_BODY },
    ]);
  });

  it('connect sem QR, ou com algo que não é imagem PNG embutida → null', async () => {
    evolution.instanceState = 'close';
    for (const value of [null, 'http://SENTINELA', 'SENTINELA']) {
      evolution.qrCode = value;
      expect(await client.connectInstance()).toBeNull();
    }
  });

  it('desconectar ignora 400 e 404 do logout e do delete', async () => {
    for (const status of [400, 404]) {
      evolution.routeStatus.set(LOGOUT, status);
      evolution.routeStatus.set(DELETE, status);
      await expect(client.logoutInstance()).resolves.toBeUndefined();
      await expect(client.deleteInstance()).resolves.toBeUndefined();
    }
    evolution.routeStatus.set(LOGOUT, 500);
    await expect(client.logoutInstance()).rejects.toBeInstanceOf(IntegrationError);
  });

  it('usa os tempos limite do contrato', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    await client.checkAvailability();
    await client.instanceState();
    await client.createInstance();
    await client.connectInstance();
    await client.logoutInstance();
    await client.deleteInstance();
    expect(timeout.mock.calls.map(([ms]) => ms)).toEqual([3000, 5000, 20000, 20000, 20000, 20000]);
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
      evolution.instanceState = raw;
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

  it('sem instância: cria e devolve o QR só nesta resposta autenticada', async () => {
    const response = await pair();
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ state: 'connecting', qrCode: QR_1 });
    expect(evolution.routes()).toEqual([STATE, CREATE]);
    expect(evolution.calls[1]?.body).toEqual(CREATE_BODY);
    expect((await state()).text).not.toContain('base64');
  });

  it('já conectado → 409 sem nenhuma chamada que altere a sessão', async () => {
    evolution.instanceState = 'open';
    const response = await pair();
    expect(response.status).toBe(409);
    expect(response.body).toEqual({ error: { code: 'SESSION_ALREADY_CONNECTED' } });
    expect(evolution.routes()).toEqual([STATE]);
  });

  it('durante o pareamento devolve o QR vigente e um novo depois que expira', async () => {
    await pair();
    expect((await pair()).body).toEqual({ state: 'connecting', qrCode: QR_1 });
    evolution.qrCode = QR_2;
    expect((await pair()).body).toEqual({ state: 'connecting', qrCode: QR_2 });
    expect(evolution.routes().filter((route) => route === CREATE)).toHaveLength(1);
  });

  it('close com sessão restaurável: reconecta sem QR e sem recriar', async () => {
    evolution.instanceState = 'close';
    evolution.connectRestores = true;
    expect((await pair()).body).toEqual({ state: 'connecting', qrCode: null });
    expect(evolution.routes()).toEqual([STATE, CONNECT]);
    expect((await state()).body).toEqual({ state: 'connected' });
  });

  it('close sem QR responde qrCode nulo e nunca apaga a instância', async () => {
    evolution.instanceState = 'close';
    evolution.qrCode = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      expect((await pair()).body).toEqual({ state: 'connecting', qrCode: null });
    }
    expect(evolution.routes().filter((route) => route.startsWith('DELETE'))).toEqual([]);
    expect(evolution.routes()).not.toContain(CREATE);
  });

  it('pareamentos simultâneos criam a instância uma só vez', async () => {
    evolution.delayMs = 30;
    const responses = await Promise.all([pair(), pair(), pair(), pair()]);
    for (const response of responses) expect(response.status).toBe(200);
    expect(evolution.routes().filter((route) => route === CREATE)).toHaveLength(1);
  });

  it('uma falha não trava a fila de operações', async () => {
    evolution.routeStatus.set(CREATE, 500);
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
    evolution.instanceState = 'open';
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
      evolution.instanceState = raw;
      expect((await disconnect()).status).toBe(204);
      expect(evolution.routes()).toEqual([LOGOUT, DELETE]);
    });
  }
});
