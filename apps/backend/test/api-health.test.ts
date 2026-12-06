import { setTimeout as delay } from 'node:timers/promises';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { StorageUnavailableError } from '../src/storage/storage.js';
import { seedAccount } from './accounts.js';
import { captureOutput, type Capture } from './capture-output.js';
import { FakeEvolution } from './fake-evolution.js';
import { FakeStorage } from './fake-storage.js';
import { TEST_SECRETS, testEnv } from './test-env.js';

describe('GET /api/health', () => {
  const evolution = new FakeEvolution(TEST_SECRETS.EVOLUTION_API_KEY);
  let app: NestExpressApplication;
  let capture: Capture;
  const storage = new FakeStorage();

  beforeAll(async () => {
    await evolution.start();
    app = await createApp(testEnv({ EVOLUTION_BASE_URL: evolution.url }), storage);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    await evolution.stop();
  });

  beforeEach(() => {
    evolution.reset();
    Object.assign(storage, { prepared: true, available: true, delayMs: 0 });
    storage.accounts.accounts = [];
    capture = captureOutput();
  });
  afterEach(() => {
    capture.restore();
    vi.restoreAllMocks();
  });

  async function health(
    whatsappIntegration: string,
    storageState = 'available',
    administrator = storageState === 'available' ? 'missing' : 'unknown',
  ) {
    const response = await request(app.getHttpServer()).get('/api/health');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      backend: 'available',
      whatsappIntegration,
      storage: storageState,
      administrator,
    });
    expect(response.headers['cache-control']).toBe('no-store');
    for (const text of [JSON.stringify(response.headers), response.text, capture.text()]) {
      expect(text).not.toContain('SENTINELA');
      expect(text).not.toContain(evolution.url);
    }
  }

  it('sem autenticação, informa disponível após consulta autenticada com 2xx', async () => {
    await health('available');
    expect(evolution.routes()).toEqual(['GET /instance/fetchInstances']);
    expect(evolution.calls[0]?.apikey).toBe(TEST_SECRETS.EVOLUTION_API_KEY);
  });

  for (const status of [401, 403]) {
    it(`${status} → não autenticada`, async () => {
      evolution.forcedStatus = status;
      await health('unauthenticated');
    });
  }

  it('500 → indisponível', async () => {
    evolution.forcedStatus = 500;
    await health('unavailable');
  });

  it('sem resposta em 3 s → indisponível', async () => {
    evolution.delayMs = 4000;
    const started = Date.now();
    await health('unavailable');
    expect(Date.now() - started).toBeGreaterThanOrEqual(2900);
    expect(Date.now() - started).toBeLessThan(3900);
  }, 10_000);

  it('conexão recusada → indisponível, e recupera sem reiniciar o backend', async () => {
    await evolution.stop();
    await health('unavailable');
    await evolution.start();
    await health('available');
  });

  it('armazenamento inacessível → indisponível, sem afetar a integração', async () => {
    storage.available = false;
    await health('available', 'unavailable');
    storage.available = true;
    await health('available');
  });

  it('armazenamento não preparado → indisponível', async () => {
    storage.prepared = false;
    await health('available', 'unavailable');
  });

  it('sem conta de administrador, nem com contas comuns, informa que ele falta (US1.1)', async () => {
    await health('available', 'available', 'missing');
    await seedAccount(storage, { role: 'common' });
    await health('available', 'available', 'missing');
  });

  it('com administrador, informa que ele existe, sem nome nem outro dado', async () => {
    const { name } = await seedAccount(storage);
    await health('available', 'available', 'present');
    const response = await request(app.getHttpServer()).get('/api/health');
    expect(response.text).not.toContain(name);
  });

  it('sem armazenamento, não se sabe se há administrador (FR-011)', async () => {
    await seedAccount(storage);
    storage.available = false;
    await health('available', 'unavailable', 'unknown');
  });

  it('consulta do administrador que falha sozinha → desconhecido', async () => {
    vi.spyOn(storage.accounts, 'hasAdministrator').mockRejectedValue(new StorageUnavailableError());
    await health('available', 'available', 'unknown');
  });

  it('as consultas correm em paralelo: três atrasos de 3 s respondem abaixo de 4 s', async () => {
    evolution.delayMs = 4000;
    storage.delayMs = 3000;
    vi.spyOn(storage.accounts, 'hasAdministrator').mockImplementation(async () => {
      await delay(3000);
      return false;
    });
    const started = Date.now();
    await health('unavailable');
    expect(Date.now() - started).toBeGreaterThanOrEqual(2900);
    expect(Date.now() - started).toBeLessThan(4000);
  }, 10_000);
});
