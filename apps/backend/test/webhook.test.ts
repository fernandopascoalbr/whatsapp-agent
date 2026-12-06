import { setTimeout as delay } from 'node:timers/promises';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { ADMIN, signedIn } from './accounts.js';
import { captureOutput, type Capture } from './capture-output.js';
import { FakeStorage } from './fake-storage.js';
import { TEST_SECRETS, testEnv } from './test-env.js';

/** Aviso sintético no formato da Evolution, com marcadores nos campos que devem ser descartados. */
const notice = (overrides: Record<string, unknown> = {}) => ({
  event: 'messages.upsert',
  instance: 'operator',
  data: {
    key: { remoteJid: '00000000000@s.whatsapp.net' },
    pushName: 'SENTINELA-NOME',
    message: { conversation: 'SENTINELA-CONTEUDO' },
  },
  date_time: 'SENTINELA-HORARIO',
  sender: '00000000000@s.whatsapp.net',
  apikey: 'SENTINELA-APIKEY',
  server_url: 'http://SENTINELA-URL',
  destination: 'SENTINELA-DESTINO',
  ...overrides,
});

const FORBIDDEN = /SENTINELA|00000000000/;

describe('avisos da Evolution', () => {
  let storage: FakeStorage;
  let app: NestExpressApplication;
  let capture: Capture;
  let cookie: string;

  beforeEach(async () => {
    storage = new FakeStorage();
    app = await createApp(testEnv(), storage);
    await app.init();
    capture = captureOutput();
    cookie = await signedIn(app, storage);
  });

  afterEach(async () => {
    const output = capture.text();
    capture.restore();
    await app.close();
    expect(output).not.toMatch(FORBIDDEN);
  });

  function send(body: unknown, secret: string | null = TEST_SECRETS.WEBHOOK_SECRET) {
    const pending = request(app.getHttpServer())
      .post('/webhooks/evolution')
      .set('content-type', 'application/json');
    if (secret !== null) pending.set('x-webhook-secret', secret);
    return pending.send(typeof body === 'string' ? body : JSON.stringify(body));
  }

  async function notices() {
    const response = await request(app.getHttpServer())
      .get('/api/whatsapp/notices')
      .set('cookie', cookie);
    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.text).not.toMatch(FORBIDDEN);
    return response.body;
  }

  async function expectRejected(pending: ReturnType<typeof send>, status: number, code: string) {
    const response = await pending;
    expect(response.status).toBe(status);
    expect(response.body).toEqual({ error: { code } });
    expect(response.text).not.toMatch(FORBIDDEN);
    expect(storage.recorded).toEqual([]);
  }

  it('aceita aviso autenticado e guarda só tipo, horário e quantidade', async () => {
    const response = await send(notice());
    expect(response.status).toBe(200);
    expect(response.text).not.toMatch(FORBIDDEN);
    await send(notice());
    await send(notice({ event: 'connection.update', data: [] }));

    const result = await notices();
    const instant = expect.stringMatching(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/);
    expect(result).toEqual({
      total: 3,
      lastReceivedAt: instant,
      types: {
        'messages.upsert': { count: 2, lastReceivedAt: instant },
        'connection.update': { count: 1, lastReceivedAt: instant },
      },
    });
    // Do aviso, somente o tipo chega ao armazenamento.
    expect(storage.recorded).toEqual([
      'record messages.upsert',
      'record messages.upsert',
      'record connection.update',
    ]);
  });

  it('o aviso é contado sem administrador, e quem for criado depois o vê (US3.3)', async () => {
    storage.accounts.accounts = [];
    storage.accounts.accesses.clear();
    storage.connections.list = [];
    expect((await send(notice())).status).toBe(200);
    expect(storage.accounts.calls).toEqual([]);
    cookie = await signedIn(app, storage);
    expect((await notices()).total).toBe(1);
  });

  it('tipo desconhecido, mas válido, conta em other', async () => {
    expect((await send(notice({ event: 'sentinela.tipo-novo_x' }))).status).toBe(200);
    const result = await notices();
    expect(Object.keys(result.types)).toEqual(['other']);
  });

  for (const [name, secret] of [
    ['ausente', null],
    ['vazio', ''],
    ['errado', 'SENTINELA-errado'],
    ['da chave da Evolution', TEST_SECRETS.EVOLUTION_API_KEY],
  ] as const) {
    it(`segredo ${name} → 401`, async () => {
      await expectRejected(send(notice(), secret), 401, 'UNAUTHORIZED');
    });
  }

  it('sem segredo, o corpo nem é interpretado', async () => {
    await expectRejected(send('{SENTINELA', null), 401, 'UNAUTHORIZED');
  });

  const invalid: [string, unknown][] = [
    ['JSON malformado', '{"event": SENTINELA-CONTEUDO'],
    ['corpo em lista', [notice()]],
    ['event ausente', notice({ event: undefined })],
    ['event não textual', notice({ event: ['messages.upsert'] })],
    ['event em maiúsculas', notice({ event: 'MESSAGES_UPSERT' })],
    ['event com texto livre', notice({ event: 'SENTINELA livre' })],
    ['event longo demais', notice({ event: 'a'.repeat(65) })],
    ['instance ausente', notice({ instance: undefined })],
    ['instance não textual', notice({ instance: ['operator'] })],
    ['instance longa demais', notice({ instance: 'a'.repeat(65) })],
    ['data ausente', notice({ data: undefined })],
    ['data nulo', notice({ data: null })],
    ['data textual', notice({ data: 'SENTINELA' })],
    ['date_time ausente', notice({ date_time: undefined })],
    ['date_time numérico', notice({ date_time: 1 })],
  ];
  for (const [name, body] of invalid) {
    it(`${name} → 400`, async () => {
      await expectRejected(send(body), 400, 'BAD_REQUEST');
    });
  }

  it('corpo que não é declarado como JSON → 400', async () => {
    const pending = request(app.getHttpServer())
      .post('/webhooks/evolution')
      .set('x-webhook-secret', TEST_SECRETS.WEBHOOK_SECRET)
      .set('content-type', 'text/plain')
      .send(JSON.stringify(notice()));
    await expectRejected(pending, 400, 'BAD_REQUEST');
  });

  it('aceita corpo grande dentro de 5 MB', async () => {
    const body = notice({ data: { media: 'x'.repeat(4.9 * 1024 * 1024) } });
    expect((await send(body)).status).toBe(200);
  });

  it('acima de 5 MB → 413', async () => {
    const body = notice({ data: { media: 'x'.repeat(5 * 1024 * 1024) } });
    await expectRejected(send(body), 413, 'PAYLOAD_TOO_LARGE');
  });

  it('o limite de 5 MB vale só para o webhook', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/session')
      .set('x-requested-with', 'whatsapp-agent')
      .send({ name: ADMIN, password: 'x'.repeat(100 * 1024) });
    expect(response.status).toBe(413);
  });

  it('o aviso não exige cabeçalho de interface nem cookie, e não há rota em /api', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/webhooks/evolution')
      .set('x-requested-with', 'whatsapp-agent')
      .set('x-webhook-secret', TEST_SECRETS.WEBHOOK_SECRET)
      .send(notice());
    expect(response.status).toBe(404);
    expect(storage.recorded).toEqual([]);
  });

  describe('vínculo vigente (FR-007)', () => {
    const NAME = `wa-${'a'.repeat(32)}`;
    const connections = () => storage.connections.list;

    async function expectUnknown(instance: string) {
      const before = structuredClone(connections());
      const response = await send(notice({ instance }));
      expect(response.status).toBe(404);
      expect(response.body).toEqual({ error: { code: 'NOT_FOUND' } });
      expect(response.text).not.toMatch(FORBIDDEN);
      expect(connections()).toEqual(before);
    }

    for (const [label, instance] of [
      ['outro nome', 'SENTINELA'],
      ['nome com o limite de 64', 'a'.repeat(64)],
      ['nome vazio', ''],
      ['nome no formato sem vínculo', NAME],
    ] as const) {
      it(`${label} → 404, sem registro`, async () => {
        await expectUnknown(instance);
      });
    }

    for (const state of ['linked', 'ending'] as const) {
      it(`vínculo ${state}: contado na conexão que o nomeia`, async () => {
        const [owner] = connections();
        owner!.link = { name: NAME, state };
        expect((await send(notice({ instance: NAME }))).status).toBe(200);
        expect((await notices()).total).toBe(1);
        // `operator` deixou de ser nomeado e há conexão: não é adotado de novo.
        await expectUnknown('operator');
      });
    }

    it('criação sem pedido pendente → 404, sem registro', async () => {
      connections()[0]!.link = { name: NAME, state: 'creating' };
      await expectUnknown(NAME);
    });

    it('operator sem conexão alguma é adotado e contado, e fica com o administrador criado depois (US2.6)', async () => {
      storage.accounts.accounts = [];
      storage.accounts.accesses.clear();
      storage.connections.list = [];
      await expectUnknown(NAME);
      expect((await send(notice())).status).toBe(200);
      expect((await send(notice())).status).toBe(200);
      expect(connections()).toHaveLength(1);
      expect(connections()[0]).toMatchObject({
        accountId: null,
        link: { name: 'operator', state: 'linked' },
      });
      cookie = await signedIn(app, storage);
      expect((await notices()).total).toBe(2);
    });

    it('cada conta consulta somente os avisos da própria conexão', async () => {
      expect((await send(notice())).status).toBe(200);
      connections()[0]!.accountId = 'id-de-outra-conta';
      expect(await notices()).toEqual({ total: 0, lastReceivedAt: null, types: {} });
    });
  });

  describe('armazenamento', () => {
    const unavailable = { error: { code: 'STORAGE_UNAVAILABLE' } };

    for (const [name, state] of [
      ['não preparado', { prepared: false }],
      ['inacessível', { available: false }],
    ] as const) {
      it(`${name}: aviso e consulta recebem 503 STORAGE_UNAVAILABLE`, async () => {
        Object.assign(storage, state);
        const sent = await send(notice());
        expect(sent.status).toBe(503);
        expect(sent.body).toEqual(unavailable);
        const read = await request(app.getHttpServer())
          .get('/api/whatsapp/notices')
          .set('cookie', cookie);
        expect(read.status).toBe(503);
        expect(read.body).toEqual(unavailable);
        expect(read.headers['cache-control']).toBe('no-store');
        expect(storage.connections.total).toBe(0);
      });
    }

    it('o aviso só é confirmado depois de registrado', async () => {
      let release = () => {};
      storage.gate = new Promise((resolve) => (release = resolve));
      let status: number | undefined;
      const pending = send(notice()).then((response) => (status = response.status));
      await vi.waitFor(() => expect(storage.recorded).toHaveLength(1));
      await delay(100);
      expect(status).toBeUndefined();
      release();
      await pending;
      expect(status).toBe(200);
      expect(storage.connections.total).toBe(1);
    });

    it('as recusas 401 e 400 vêm antes de qualquer acesso, mesmo com ele fora', async () => {
      storage.available = false;
      await expectRejected(send(notice(), 'SENTINELA-errado'), 401, 'UNAUTHORIZED');
      await expectRejected(send(notice({ event: 'SENTINELA livre' })), 400, 'BAD_REQUEST');
      const read = await request(app.getHttpServer()).get('/api/whatsapp/notices');
      expect(read.status).toBe(401);
      expect(storage.calls).toEqual([]);
    });
  });
});
