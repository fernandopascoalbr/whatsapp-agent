import 'reflect-metadata';
import { Body, Controller, Get, Module, Post } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ApiException, SafeExceptionFilter } from '../src/shared/safe-exception.filter.js';
import { captureOutput, type Capture } from './capture-output.js';
import { createApp } from '../src/app.js';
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
