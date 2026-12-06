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
      .send({ event: 'messages.upsert', instance: 'operator', data: {}, date_time: 'x' });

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
