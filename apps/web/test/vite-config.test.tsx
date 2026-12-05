// @vitest-environment node
import { once } from 'node:events';
import { createServer, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer, type ProxyOptions, type ViteDevServer } from 'vite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import config from '../vite.config';

const proxy = config.server?.proxy as Record<string, ProxyOptions>;

describe('servidor de desenvolvimento', () => {
  it('escuta na porta 8080 e repassa somente /api/ ao backend', () => {
    expect(config.server?.port).toBe(8080);
    expect(config.server?.host).toBe(true);
    expect(Object.keys(proxy)).toEqual(['^/api/']);
    expect(proxy['^/api/']?.target).toBe('http://backend:3000');
  });

  it('não habilita CORS, como na execução construída', () => {
    expect(config.server?.cors).toBe(false);
  });
});

describe('fronteira do repasse no servidor de desenvolvimento', () => {
  const received: string[] = [];
  let backend: Server;
  let vite: ViteDevServer;
  let port: number;

  beforeAll(async () => {
    backend = createServer((incoming, response) => {
      received.push(incoming.url ?? '');
      response.end('backend');
    });
    backend.listen(0, '127.0.0.1');
    await once(backend, 'listening');
    const target = `http://127.0.0.1:${(backend.address() as AddressInfo).port}`;
    vite = await createViteServer({
      configFile: false,
      root: fileURLToPath(new URL('..', import.meta.url)),
      logLevel: 'silent',
      optimizeDeps: { noDiscovery: true },
      server: {
        ...config.server,
        host: '127.0.0.1',
        port: 0,
        strictPort: false,
        proxy: { '^/api/': { ...proxy['^/api/'], target } },
      },
    });
    await vite.listen();
    port = (vite.httpServer?.address() as AddressInfo).port;
  });

  afterAll(async () => {
    await vite.close();
    backend.close();
  });

  beforeEach(() => (received.length = 0));

  /** Envia o caminho exatamente como escrito, sem normalização do cliente. */
  const post = (path: string) =>
    new Promise<number>((resolve, reject) => {
      const pending = request({ host: '127.0.0.1', port, method: 'POST', path }, (response) => {
        response.resume();
        response.on('end', () => resolve(response.statusCode ?? 0));
      });
      pending.on('error', reject);
      pending.end('{}');
    });

  it('repassa um caminho comum de /api/', async () => {
    expect(await post('/api/health?x=1')).toBe(200);
    expect(received).toEqual(['/api/health?x=1']);
  });

  for (const path of [
    '/api/../webhooks/evolution',
    '/api/%2e%2e/webhooks/evolution',
    '/api/%2E./webhooks/evolution',
    '/api/./../webhooks/evolution',
    '/api/x/../../webhooks/evolution',
    '/api/..\\webhooks\\evolution',
    '/webhooks/evolution',
    '//webhooks/evolution',
  ]) {
    it(`não leva ${path} para fora de /api/`, async () => {
      await post(path);
      for (const url of received) {
        expect(new URL(`http://backend${url}`).pathname).toMatch(/^\/api\//);
      }
    });
  }
});
