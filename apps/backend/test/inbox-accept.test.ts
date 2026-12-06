// Configuração e aceite da caixa de entrada (US1.10, FR-004, US6.1; contracts/http-api.md).
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { CURRENT_ACCEPT_VERSION } from '../src/storage/index.js';
import { HEADER, seedAccount, signIn } from './accounts.js';
import { FakeEvolution } from './fake-evolution.js';
import { FakeStorage } from './fake-storage.js';
import { MESSAGE_DATA } from './notice-data.js';
import { TEST_SECRETS, testEnv } from './test-env.js';

const NONE = {
  policyVersion: CURRENT_ACCEPT_VERSION,
  accepted: false,
  collecting: false,
  retentionDays: 30,
  sealedAt: null,
  linkState: null,
};
const ABSENT = Symbol('ausente');
const evolution = new FakeEvolution(TEST_SECRETS.EVOLUTION_API_KEY);

describe('configuração e aceite da caixa de entrada', () => {
  let storage: FakeStorage;
  let app: NestExpressApplication;
  let cookie: string;
  let accountId: string;

  beforeAll(() => evolution.start());
  afterAll(() => evolution.stop());
  beforeEach(async () => {
    evolution.reset();
    storage = new FakeStorage();
    app = await createApp(testEnv({ EVOLUTION_BASE_URL: evolution.url }), storage);
    await app.init();
    accountId = (await seedAccount(storage, { name: 'sentinela.ana', role: 'common' })).id;
    cookie = await signIn(app, 'sentinela.ana');
  });
  afterEach(() => app.close());

  const call = (method: 'get' | 'post' | 'delete', path: string, as = cookie) =>
    request(app.getHttpServer())[method](path).set(...HEADER).set('cookie', as);
  const overview = async () => {
    const response = await call('get', '/api/inbox');
    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    return response.body;
  };
  const accept = (version: unknown = CURRENT_ACCEPT_VERSION, as = cookie) =>
    call('post', '/api/inbox/accept', as).send(version === ABSENT ? {} : { version });
  const pair = (body?: object) => call('post', '/api/whatsapp/session/pairing').send(body);
  const notify = (timestamp: number, id: string, instance: string) =>
    request(app.getHttpServer())
      .post('/webhooks/evolution')
      .set('x-webhook-secret', TEST_SECRETS.WEBHOOK_SECRET)
      .send({
        event: 'messages.upsert',
        instance,
        date_time: 'x',
        data: { ...MESSAGE_DATA, key: { ...MESSAGE_DATA.key, id }, messageTimestamp: timestamp },
      });
  const linkName = () => storage.connections.list.find((item) => item.accountId === accountId)!.link!.name;
  const future = () => Math.floor(Date.now() / 1000) + 5;

  it('sem conexão: estado padrão, sem aceite e sem coleta', async () => {
    expect(await overview()).toEqual(NONE);
  });

  describe('POST /api/inbox/accept', () => {
    it('versão vigente: 204 e o aceite fica gravado, sem vínculo ainda não coleta', async () => {
      expect((await accept()).status).toBe(204);
      expect(await overview()).toEqual({ ...NONE, accepted: true });
    });

    it('outra versão: 409 e nada muda', async () => {
      const response = await accept(CURRENT_ACCEPT_VERSION + 1);
      expect(response.status).toBe(409);
      expect(response.body).toEqual({ error: { code: 'ACCEPT_VERSION_OUTDATED' } });
      expect(await overview()).toEqual(NONE);
    });

    it.each([[ABSENT], ['1'], [1.5], [null]])('versão %s: 400', async (version) => {
      expect((await accept(version)).status).toBe(400);
      expect(await overview()).toEqual(NONE);
    });

    it('acesso encerrado: 401 e nada muda', async () => {
      const old = cookie;
      expect((await call('delete', '/api/session')).status).toBe(204);
      expect((await accept(CURRENT_ACCEPT_VERSION, old)).status).toBe(401);
      cookie = await signIn(app, 'sentinela.ana');
      expect(await overview()).toEqual(NONE);
    });

    it('aceitar de novo não move o início da coleta', async () => {
      await accept();
      const settings = storage.connections.list[0]!.settings!;
      const first = settings.collectFrom;
      await new Promise((resolve) => setTimeout(resolve, 5));
      expect((await accept()).status).toBe(204);
      expect(settings.collectFrom).toEqual(first);
    });
  });

  describe('pareamento', () => {
    it('com inboxVersion vigente grava o aceite junto do vínculo e passa a coletar', async () => {
      expect((await pair({ inboxVersion: CURRENT_ACCEPT_VERSION })).status).toBe(200);
      expect(await overview()).toEqual({ ...NONE, accepted: true, collecting: true, linkState: 'linked' });
      await notify(future(), 'm1', linkName());
      expect(storage.inbox.messages).toHaveLength(1);
    });

    it.each([
      ['sem corpo', undefined],
      ['sem a versão', {}],
      ['versão antiga', { inboxVersion: CURRENT_ACCEPT_VERSION - 1 }],
      ['versão futura', { inboxVersion: CURRENT_ACCEPT_VERSION + 1 }],
      ['versão que não é número', { inboxVersion: '1' }],
    ])('%s: vincula sem aceite e nada é guardado', async (_name, body) => {
      expect((await pair(body)).status).toBe(200);
      expect(await overview()).toEqual({ ...NONE, linkState: 'linked' });
      expect((await notify(future(), 'm1', linkName())).status).toBe(200);
      expect(storage.inbox.messages).toEqual([]);
    });

    it('conexão existente sem aceite não coleta; depois do aceite coleta só o que chegar depois', async () => {
      await pair();
      const name = linkName();
      await notify(future(), 'antes', name);
      expect(storage.inbox.messages).toEqual([]);
      await accept();
      expect(await overview()).toEqual({ ...NONE, accepted: true, collecting: true, linkState: 'linked' });
      await notify(Math.floor(Date.now() / 1000) - 60, 'velha', name);
      expect(storage.inbox.messages).toEqual([]);
      await notify(future(), 'nova', name);
      expect(storage.inbox.messages.map((message) => message.externalId)).toEqual(['nova']);
    });
  });

  it('versão nova do texto pausa a coleta até novo aceite', async () => {
    await pair({ inboxVersion: CURRENT_ACCEPT_VERSION });
    storage.connections.list[0]!.settings!.acceptedVersion = CURRENT_ACCEPT_VERSION - 1;
    expect(await overview()).toEqual({ ...NONE, accepted: false, collecting: false, linkState: 'linked' });
    await notify(future(), 'm1', linkName());
    expect(storage.inbox.messages).toEqual([]);
    await accept();
    expect((await overview()).collecting).toBe(true);
  });

  it('sessão preservada sem dono só conta os avisos', async () => {
    await storage.connections.adoptPreserved();
    expect((await notify(future(), 'm1', 'operator')).status).toBe(200);
    expect(storage.inbox.messages).toEqual([]);
    expect(storage.connections.total).toBe(1);
  });
});
