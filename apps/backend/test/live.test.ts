import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { ConfigError } from '../src/shared/config.js';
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

describe('inicialização', () => {
  it('a aplicação não inicia com configuração inválida', async () => {
    const env = testEnv({ OPERATOR_SECRET: '', WEBHOOK_SECRET: 'CHANGE_ME_x' });
    await expect(createApp(env)).rejects.toThrow(ConfigError);
    await expect(createApp(env)).rejects.toThrow(/OPERATOR_SECRET, WEBHOOK_SECRET/);
  });
});
