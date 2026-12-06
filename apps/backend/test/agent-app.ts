// Aplicação completa com armazenamento falso e o provedor de IA como servidor HTTP local (T022 a T025).
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { CURRENT_ACCEPT_VERSION } from '../src/storage/index.js';
import { HEADER, signedIn, type Seed } from './accounts.js';
import { LocalProviderServer } from './ai-local-server.js';
import { FakeStorage } from './fake-storage.js';
import { testEnv } from './test-env.js';

export const KEY = 'ab'.repeat(32);
export const OTHER_KEY = 'cd'.repeat(32);
export const TOKEN = 'SENTINELA-token-anthropic-0001';
export const WINDOWS = Array.from({ length: 7 }, () => [{ start: 0, end: 1440 }]);
export const CONFIG_BODY = {
  enabled: false,
  provider: 'anthropic',
  model: null,
  mode: 'approval',
  prompt: null,
  timezone: 'America/Sao_Paulo',
  windows: WINDOWS,
};

export class AgentApp {
  readonly server = new LocalProviderServer();
  storage = new FakeStorage();
  app!: NestExpressApplication;

  async start(env: NodeJS.ProcessEnv = { AI_TOKEN_KEY: KEY }): Promise<void> {
    if (!this.server.url) await this.server.start();
    this.server.seen.length = 0;
    this.server.status = 200;
    this.storage = new FakeStorage();
    this.app = await createApp(
      testEnv({ AI_ANTHROPIC_BASE_URL: this.server.url, AI_OPENAI_BASE_URL: this.server.url, ...env }),
      this.storage,
    );
    await this.app.init();
  }

  async close(): Promise<void> {
    await this.app.close();
  }

  async stop(): Promise<void> {
    await this.server.stop();
  }

  /** Conta comum com sessão; devolve o cookie. */
  signIn(seed: Seed = { name: 'sentinela.ana', role: 'common' }): Promise<string> {
    return signedIn(this.app, this.storage, seed);
  }

  call(method: 'get' | 'post' | 'put' | 'delete', path: string, cookie: string) {
    return request(this.app.getHttpServer())[method](path).set(...HEADER).set('cookie', cookie);
  }

  /** Aceite da coleta da 005: a conexão passa a coletar. */
  inboxAccept(cookie: string) {
    return this.call('post', '/api/inbox/accept', cookie).send({ version: CURRENT_ACCEPT_VERSION });
  }
}
