import 'reflect-metadata';
import { Body, Controller, Get, Module, Post } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ApiException, SafeExceptionFilter } from '../src/shared/safe-exception.filter.js';
import { captureOutput, type Capture } from './capture-output.js';
import { createApp } from '../src/app.js';
import { ResidueService } from '../src/features/connections/index.js';
import { HEADER, seedAccount, signIn } from './accounts.js';
import { EVOLUTION_BODY_SENTINEL, FakeEvolution } from './fake-evolution.js';
import { MESSAGE_DATA } from './notice-data.js';
import { FakeStorage } from './fake-storage.js';
import { TEST_SECRETS, testEnv } from './test-env.js';

const SENTINEL = 'SENTINELA-CONTEUDO';

@Controller('probe')
class ProbeController {
  @Post('echo')
  echo(@Body() body: unknown) {
    return { received: typeof body };
  }

  @Get('crash')
  crash(): never {
    throw new Error(`falhou com ${SENTINEL}`);
  }

  @Get('known')
  known(): never {
    throw new ApiException(409, 'SESSION_ALREADY_CONNECTED');
  }
}

@Module({ controllers: [ProbeController] })
class ProbeModule {}

describe('erros seguros', () => {
  let app: NestExpressApplication;
  let capture: Capture;

  beforeAll(async () => {
    app = await NestFactory.create<NestExpressApplication>(ProbeModule, {
      bodyParser: false,
      logger: ['error', 'warn'],
    });
    app.useGlobalFilters(new SafeExceptionFilter());
    app.useBodyParser('json', { limit: '1kb' });
    await app.init();
  });

  afterAll(() => app.close());

  beforeEach(() => {
    capture = captureOutput();
  });
  afterEach(() => capture.restore());

  const http = () => request(app.getHttpServer());

  function expectSafe(body: unknown, text: string, code: string) {
    expect(body).toEqual({ error: { code } });
    expect(text).not.toContain(SENTINEL);
    expect(capture.text()).not.toContain(SENTINEL);
  }

  it('JSON malformado → 400 constante, sem repetir o corpo', async () => {
    const response = await http()
      .post('/probe/echo')
      .set('content-type', 'application/json')
      .send(`{"a": ${SENTINEL}`);
    expect(response.status).toBe(400);
    expectSafe(response.body, response.text, 'BAD_REQUEST');
  });

  it('corpo grande demais → 413', async () => {
    const response = await http()
      .post('/probe/echo')
      .set('content-type', 'application/json')
      .send(JSON.stringify({ a: SENTINEL.repeat(200) }));
    expect(response.status).toBe(413);
    expectSafe(response.body, response.text, 'PAYLOAD_TOO_LARGE');
  });

  it('exceção inesperada → 500 constante e somente mensagem constante no log', async () => {
    const response = await http().get('/probe/crash');
    expect(response.status).toBe(500);
    expectSafe(response.body, response.text, 'INTERNAL_ERROR');
    expect(response.headers['cache-control']).toBe('no-store');
    expect(capture.text()).toContain('backend: unexpected error');
  });

  it('erro conhecido leva o próprio código', async () => {
    const response = await http().get('/probe/known');
    expect(response.status).toBe(409);
    expect(response.body).toEqual({ error: { code: 'SESSION_ALREADY_CONNECTED' } });
  });

  it('rota inexistente não repete o caminho pedido', async () => {
    const response = await http().get(`/${SENTINEL}`);
    expect(response.status).toBe(404);
    expectSafe(response.body, response.text, 'NOT_FOUND');
  });

  it('caminho com codificação inválida não é repetido', async () => {
    const response = await http().get(`/probe/${SENTINEL}%FF`);
    expect([400, 404]).toContain(response.status);
    expect(response.text).not.toContain(SENTINEL);
    expect(capture.text()).not.toContain(SENTINEL);
  });
});

describe('falhas do armazenamento', () => {
  const storage = new FakeStorage();
  let app: NestExpressApplication;
  let capture: Capture;

  beforeAll(async () => {
    app = await createApp(testEnv(), storage);
    await app.init();
  });
  afterAll(() => app.close());
  beforeEach(() => {
    capture = captureOutput();
  });
  afterEach(() => capture.restore());

  const notice = () =>
    request(app.getHttpServer())
      .post('/webhooks/evolution')
      .set('x-webhook-secret', TEST_SECRETS.WEBHOOK_SECRET)
      .send({ event: 'messages.upsert', instance: 'operator', data: MESSAGE_DATA, date_time: 'x' });

  it('indisponível → 503 com código constante, sem nada no log', async () => {
    storage.available = false;
    const response = await notice();
    expect(response.status).toBe(503);
    expect(response.body).toEqual({ error: { code: 'STORAGE_UNAVAILABLE' } });
    expect(capture.text()).toBe('');
  });

  it('erro inesperado dele → 500 constante, sem repetir a mensagem', async () => {
    storage.available = true;
    storage.failure = new Error(`insert falhou com ${SENTINEL}`);
    const response = await notice();
    expect(response.status).toBe(500);
    expect(response.body).toEqual({ error: { code: 'INTERNAL_ERROR' } });
    expect(response.text).not.toContain(SENTINEL);
    expect(capture.text()).not.toContain(SENTINEL);
  });
});

describe('conexões, avisos, redefinição e resíduo com sentinelas (SC-006, FR-008)', () => {
  const evolution = new FakeEvolution(TEST_SECRETS.EVOLUTION_API_KEY);
  /** O QR code só vai à conta que pareou; os outros dados pessoais não vão a ninguém. */
  const QR = 'SENTINELAQR1';
  const PERSONAL = ['00000000000', 'SENTINELA-PERFIL', 'SENTINELA-TOKEN-INSTANCIA', EVOLUTION_BODY_SENTINEL];
  const NOTICE_DATA = {
    key: { id: 'SENTINELA-ID-AVISO', remoteJid: '5511999990000@s.whatsapp.net', fromMe: false },
    messageTimestamp: 1_700_000_000,
    message: { conversation: 'SENTINELA-MENSAGEM' },
    sender: '5511999990000@s.whatsapp.net',
    pushName: 'SENTINELA-NOME-PERFIL',
    apikey: 'SENTINELA-CHAVE-DO-AVISO',
    qrcode: { base64: 'SENTINELA-QR-DO-AVISO' },
  };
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
    capture.restore();
    await app.close();
  });

  function send(method: 'get' | 'post' | 'put' | 'delete', path: string, cookie: string, body?: object) {
    const server = request(app.getHttpServer());
    return server[method](path)
      .set(...HEADER)
      .set('cookie', cookie)
      .send(body)
      .then((response) => response);
  }
  const notify = (instance: string) =>
    request(app.getHttpServer())
      .post('/webhooks/evolution')
      .set('x-webhook-secret', TEST_SECRETS.WEBHOOK_SECRET)
      .send({ event: 'messages.upsert', instance, data: NOTICE_DATA, date_time: 'SENTINELA-HORARIO' })
      .then((response) => response);

  it('0 ocorrências de QR code, número, perfil, token e conteúdo em saída, armazenamento e respostas a outras contas', async () => {
    const ana = await seedAccount(storage, { name: 'sentinela.ana', role: 'common' });
    const bia = await seedAccount(storage, { name: 'sentinela.bia', role: 'common' });
    const admin = await seedAccount(storage);
    const [a, b, root] = [
      await signIn(app, ana.name),
      await signIn(app, bia.name),
      await signIn(app, admin.name),
    ];
    const toOthers: string[] = [];
    const others = async (...pending: Promise<{ text: string }>[]) =>
      toOthers.push(...(await Promise.all(pending)).map(({ text }) => text));

    // Pareamento e aviso de Ana; Bia pareia, é redefinida e tem um pareamento abandonado.
    const paired = await send('post', '/api/whatsapp/session/pairing', a);
    expect(paired.text).toContain(QR);
    const link = storage.connections.list.find((item) => item.accountId === ana.id)!.link!.name;
    expect((await notify(link)).status).toBe(200);
    expect((await notify(`wa-${'f'.repeat(32)}`)).status).toBe(404);

    const abandoned = evolution.hold('POST /instance/create');
    const lost = send('post', '/api/whatsapp/session/pairing', b);
    await abandoned.arrived;
    await abandoned.drop();
    expect((await lost).status).toBe(503);
    await abandoned.execute();
    expect(
      (await send('put', '/api/accounts/password', root, { name: bia.name, password: 'SENTINELA-nova-senha' })).status,
    ).toBe(204);

    // Conferência de resíduo: a listagem da integração traz dados pessoais.
    evolution.instances.set(`wa-${'e'.repeat(32)}`, 'open');
    await app.get(ResidueService).sweep();

    await others(
      send('get', '/api/whatsapp/session', b),
      send('get', '/api/whatsapp/notices', b),
      send('get', '/api/whatsapp/session', root),
      send('get', '/api/accounts', root),
      send('get', '/api/whatsapp/notices', root),
    );
    const answersToAna = (await send('get', '/api/whatsapp/session', a)).text;
    toOthers.push(answersToAna, (await send('get', '/api/whatsapp/notices', a)).text);

    const stored = JSON.stringify([storage.connections.list, storage.accounts.accounts]);
    for (const secret of [...PERSONAL, ...Object.values(NOTICE_DATA).map((value) => JSON.stringify(value)), QR]) {
      expect(stored).not.toContain(secret);
    }
    for (const sentinel of [...PERSONAL, 'SENTINELA-MENSAGEM', 'SENTINELA-NOME-PERFIL', 'SENTINELA-CHAVE-DO-AVISO', 'SENTINELA-QR-DO-AVISO', '5511999990000', QR]) {
      expect(toOthers.join('\n')).not.toContain(sentinel);
      expect(capture.text()).not.toContain(sentinel);
    }
    expect(capture.text()).not.toMatch(/wa-[0-9a-f]{32}|sentinela\./i);
  });
});

describe('caixa de entrada: nenhum conteúdo fora do armazenamento (FR-017, SC-007)', () => {
  const evolution = new FakeEvolution(TEST_SECRETS.EVOLUTION_API_KEY);
  const NUMBER = '5511977770001';
  const GROUP = '120363777700000001@g.us';
  const SENTINELS = [
    'SENTINELA-TEXTO-CAIXA',
    'SENTINELA-NOME-CAIXA',
    'SENTINELA-GRUPO-CAIXA',
    'SENTINELA-LEGENDA-CAIXA',
    'SENTINELA-IMAGEM-CAIXA',
    'SENTINELA-FALHA-CAIXA',
    NUMBER,
  ];
  let storage: FakeStorage;
  let app: NestExpressApplication;
  let capture: Capture;
  let ana: string;
  let bia: string;
  const seen: string[] = [];

  beforeAll(() => evolution.start());
  afterAll(() => evolution.stop());
  beforeEach(async () => {
    evolution.reset();
    seen.length = 0;
    storage = new FakeStorage();
    app = await createApp(testEnv({ EVOLUTION_BASE_URL: evolution.url }), storage);
    await app.init();
    capture = captureOutput();
    await seedAccount(storage, { name: 'sentinela.ana', role: 'common' });
    await seedAccount(storage, { name: 'sentinela.bia', role: 'common' });
    ana = await signIn(app, 'sentinela.ana');
    bia = await signIn(app, 'sentinela.bia');
  });
  afterEach(async () => {
    capture.restore();
    await app.close();
  });

  const as = (cookie: string, method: 'get' | 'post', path: string, body?: object) =>
    request(app.getHttpServer())[method](path).set(...HEADER).set('cookie', cookie).send(body);
  const record = (text: string) => seen.push(text);

  const chat = (id: string, remoteJid: string, extra: Record<string, unknown> = {}) => ({
    key: { id, remoteJid, fromMe: false, participant: `${NUMBER}@s.whatsapp.net` },
    pushName: 'SENTINELA-NOME-CAIXA',
    messageTimestamp: Math.floor(Date.now() / 1000) + 5,
    message: { conversation: 'SENTINELA-TEXTO-CAIXA' },
    ...extra,
  });
  const image = (id: string, bytes: Buffer) =>
    chat(id, `${NUMBER}@s.whatsapp.net`, {
      message: {
        imageMessage: { mimetype: 'image/png', caption: 'SENTINELA-LEGENDA-CAIXA' },
        base64: bytes.toString('base64'),
      },
    });
  const notify = async (instance: string, data: unknown, event = 'messages.upsert') => {
    const response = await request(app.getHttpServer())
      .post('/webhooks/evolution')
      .set('x-webhook-secret', TEST_SECRETS.WEBHOOK_SECRET)
      .send({ event, instance, data, date_time: 'x' });
    record(response.text);
    record(JSON.stringify(response.headers));
    return response;
  };

  it('ingestão, repetição, 400, 413, 404, 503 e falha de gravação: 0 ocorrências fora do armazenamento', async () => {
    expect((await as(ana, 'post', '/api/whatsapp/session/pairing', { inboxVersion: 1 })).status).toBe(200);
    const name = storage.connections.list.find((item) => item.link)!.link!.name;
    evolution.groups.set(GROUP, 'SENTINELA-GRUPO-CAIXA');
    // PNG inválido: o conteúdo da imagem não é imagem e fica só na recusa.
    const fake = Buffer.from('SENTINELA-IMAGEM-CAIXA');

    expect((await notify(name, chat('m1', `${NUMBER}@s.whatsapp.net`))).status).toBe(200);
    expect((await notify(name, chat('m1', `${NUMBER}@s.whatsapp.net`))).status).toBe(200);
    expect((await notify(name, chat('g1', GROUP))).status).toBe(200);
    expect((await notify(name, image('i1', fake))).status).toBe(200);
    expect((await notify(name, { ...chat('x', GROUP), message: undefined })).status).toBe(400);
    const big = { ...chat('b1', GROUP), extra: 'SENTINELA-TEXTO-CAIXA'.repeat(1_200_000) };
    expect((await notify(name, big)).status).toBe(413);
    expect((await notify(`wa-${'e'.repeat(32)}`, chat('n1', GROUP))).status).toBe(404);

    storage.available = false;
    expect((await notify(name, chat('s1', GROUP))).status).toBe(503);
    storage.available = true;
    storage.failure = new Error('SENTINELA-FALHA-CAIXA SENTINELA-TEXTO-CAIXA');
    expect((await notify(name, chat('f1', GROUP))).status).toBe(500);
    storage.failure = undefined;

    // O armazenamento guardou o conteúdo, e só ele.
    expect(storage.inbox.messages.length).toBeGreaterThan(0);
    expect(JSON.stringify(storage.connections.list.map(({ notices }) => notices))).not.toMatch(/SENTINELA/);

    for (const cookie of [ana, bia]) {
      for (const path of ['/api/inbox', '/api/whatsapp/notices', '/api/whatsapp/session']) {
        const response = await as(cookie, 'get', path);
        record(response.text);
        record(JSON.stringify(response.headers));
      }
    }
    const refused = await as(ana, 'post', '/api/inbox/accept', { version: 99 });
    record(refused.text);

    const urls = evolution.calls.map((call) => call.path);
    const joined = [...seen, capture.text(), ...urls].join('\n');
    for (const sentinel of SENTINELS) expect(joined).not.toContain(sentinel);
    // A consulta do grupo leva o identificador dele, nunca nome, número ou texto.
    expect(urls.filter((path) => path.includes('findGroupInfos'))).not.toHaveLength(0);
  });
});
