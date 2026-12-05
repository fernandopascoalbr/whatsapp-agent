import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { ConfigError } from '../src/shared/config.js';
import { FakeStorage } from './fake-storage.js';
import { testEnv } from './test-env.js';

describe('GET /health/live', () => {
  let app: NestExpressApplication;
  const fetchSpy = vi.spyOn(globalThis, 'fetch');

  beforeAll(async () => {
    app = await createApp(testEnv());
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    fetchSpy.mockRestore();
  });

  it('responde 200 sem consultar a Evolution', async () => {
    const response = await request(app.getHttpServer()).get('/health/live');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ok' });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('não habilita CORS nem anuncia a tecnologia', async () => {
    const response = await request(app.getHttpServer())
      .get('/health/live')
      .set('origin', 'http://exemplo.invalid');
    expect(response.headers['access-control-allow-origin']).toBeUndefined();
    expect(response.headers['x-powered-by']).toBeUndefined();
  });
});

describe('GET /health/ready', () => {
  const storage = new FakeStorage({ prepared: false, available: false });
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = await createApp(testEnv(), storage);
    await app.init();
  });
  afterAll(() => app.close());

  const ready = () => request(app.getHttpServer()).get('/health/ready');

  it('antes de preparar o armazenamento responde 503, com o processo no ar', async () => {
    const response = await ready();
    expect(response.status).toBe(503);
    expect(response.body).toEqual({ error: { code: 'STORAGE_NOT_PREPARED' } });
    expect((await request(app.getHttpServer()).get('/health/live')).status).toBe(200);
  });

  it('depois de preparado responde 200, inclusive com ele indisponível', async () => {
    storage.prepared = true;
    const response = await ready();
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ok' });
    expect(storage.calls).toEqual([]);
  });

  it('a rota não existe sob /api, que é o que o navegador alcança', async () => {
    expect((await request(app.getHttpServer()).get('/api/health/ready')).status).toBe(404);
  });
});

describe('inicialização', () => {
  it('a aplicação não inicia com configuração inválida', async () => {
    const env = testEnv({ OPERATOR_SECRET: '', WEBHOOK_SECRET: 'CHANGE_ME_x' });
    await expect(createApp(env)).rejects.toThrow(ConfigError);
    await expect(createApp(env)).rejects.toThrow(/OPERATOR_SECRET, WEBHOOK_SECRET/);
  });
});
