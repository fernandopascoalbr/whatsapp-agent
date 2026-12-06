// Rascunhos pela API: listar, aprovar, rejeitar (T028; FR-011, US4.2 a US4.5), com a integração e o armazenamento
// falsos. As corridas entre aprovação e mudança de regra são provadas no PostgreSQL real. Dados sintéticos.
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { SendLimiter } from '../src/shared/send-limiter.js';
import { HEADER, seedAccount, signIn } from './accounts.js';
import { FakeEvolution } from './fake-evolution.js';
import type { FakeRun } from './fake-agent.js';
import { FakeStorage } from './fake-storage.js';
import { TEST_SECRETS, testEnv } from './test-env.js';

const evolution = new FakeEvolution(TEST_SECRETS.EVOLUTION_API_KEY);
const LINK = `wa-${'a'.repeat(32)}`;
const SEND = `POST /message/sendText/${LINK}`;
const NUMBER = '5511900000001';
const MISSING = '3f2b8c1e-6a4d-4b7e-9c10-0a1b2c3d4e5f';
const DRAFT = 'SENTINELA-rascunho';
const NOW = new Date();

describe('rascunhos pela API', () => {
  let storage: FakeStorage;
  let app: NestExpressApplication;
  let ana: string;
  let bia: string;
  let conversation: string;

  beforeAll(() => evolution.start());
  afterAll(() => evolution.stop());
  beforeEach(async () => {
    evolution.reset();
    storage = new FakeStorage();
    app = await createApp(testEnv({ EVOLUTION_BASE_URL: evolution.url }), storage);
    await app.init();
    app.get(SendLimiter).clock = () => Date.now();
    await seedAccount(storage, { name: 'sentinela.ana', role: 'common' });
    await seedAccount(storage, { name: 'sentinela.bia', role: 'common' });
    [ana, bia] = await Promise.all(['sentinela.ana', 'sentinela.bia'].map((n) => signIn(app, n)));
    await call('post', '/api/inbox/accept', ana).send({ version: 1 });
    const scope = storage.connections.scope('id-sentinela.ana')!;
    scope.settings.collectFrom = new Date(0);
    (scope.connection as { link?: object }).link = { name: LINK, state: 'linked' };
    storage.inbox.collect(
      scope.connection, scope.settings, true, true,
      {
        externalId: 'in-1', fromMe: false, rawAt: new Date(Date.now() - 60_000), kind: 'text',
        text: 'SENTINELA-entrada', textTruncated: false, mediaBytes: null,
        chat: { kind: 'direct', number: NUMBER, name: null },
      },
      new Date(),
    );
    conversation = (await call('get', '/api/inbox/conversations', ana)).body.items[0].id;
    evolution.instances.set(LINK, 'open');
  });
  afterEach(() => app.close());

  const call = (method: 'get' | 'post', path: string, as: string) =>
    request(app.getHttpServer())[method](path).set(...HEADER).set('cookie', as);
  const sends = () => evolution.calls.filter((item) => `${item.method} ${item.path}` === SEND);
  const draft = (changes: Partial<FakeRun> = {}): FakeRun =>
    storage.agent.add({
      dueAt: NOW, accountId: 'id-sentinela.ana', conversationId: conversation, mode: 'approval',
      state: 'draft', draftText: DRAFT, draftExpiresAt: new Date(NOW.getTime() + 3_600_000), ...changes,
    });
  const approve = (id: string, body: object = {}, as = ana) => call('post', `/api/agent/drafts/${id}/approve`, as).send(body);
  const reject = (id: string, as = ana) => call('post', `/api/agent/drafts/${id}/reject`, as).send();

  it('lista só os rascunhos da própria conta, sem outros estados, com cursor', async () => {
    const first = draft({ createdAt: new Date(NOW.getTime() - 3000) });
    const second = draft({ createdAt: new Date(NOW.getTime() - 2000) });
    draft({ state: 'sent', draftText: 'SENTINELA-enviado' });
    draft({ accountId: 'id-sentinela.bia' });
    draft({ draftExpiresAt: new Date(NOW.getTime() - 1) });
    const page = await call('get', '/api/agent/drafts?limit=1', ana);
    expect(page.status).toBe(200);
    expect(page.body.items).toHaveLength(1);
    expect(page.body.items[0]).toMatchObject({ id: second.id, conversationId: conversation, text: DRAFT });
    const rest = await call('get', `/api/agent/drafts?limit=1&before=${page.body.next}`, ana);
    expect(rest.body.items.map((item: { id: string }) => item.id)).toEqual([first.id]);
    expect(page.text + rest.text).not.toContain('SENTINELA-enviado');
    expect((await call('get', '/api/agent/drafts', bia)).body.items.map((i: { text: string }) => i.text)).toEqual([DRAFT]);
    expect((await call('get', '/api/agent/drafts?limit=0', ana)).status).toBe(400);
  });

  it('aprova sem edição: envia uma vez, origem agent, resposta é o MessageItem', async () => {
    const run = draft();
    const response = await approve(run.id);
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ origin: 'agent', kind: 'text', text: DRAFT, send: { state: 'sent' } });
    expect(sends().map((item) => item.body)).toEqual([{ number: NUMBER, text: DRAFT }]);
    expect(run.state).toBe('sent');
  });

  it('aprova com texto editado: envia o editado, origem platform', async () => {
    const run = draft();
    const response = await approve(run.id, { text: 'SENTINELA-editado' });
    expect(response.body).toMatchObject({ origin: 'platform', text: 'SENTINELA-editado' });
    expect(sends().map((item) => (item.body as { text: string }).text)).toEqual(['SENTINELA-editado']);
  });

  it('duplo clique: o segundo é 409 DRAFT_NOT_AVAILABLE e nada é reenviado', async () => {
    const run = draft();
    expect((await approve(run.id)).status).toBe(200);
    const again = await approve(run.id);
    expect(again.status).toBe(409);
    expect(again.body).toEqual({ error: { code: 'DRAFT_NOT_AVAILABLE' } });
    expect(sends()).toHaveLength(1);
  });

  it('rejeitado, expirado, obsoleto e já enviado: 409 DRAFT_NOT_AVAILABLE, nada enviado', async () => {
    const rejected = draft();
    expect((await reject(rejected.id)).status).toBe(204);
    expect(rejected.state).toBe('rejected');
    const second = await reject(rejected.id);
    expect(second.status).toBe(409);
    expect(second.body).toEqual({ error: { code: 'DRAFT_NOT_AVAILABLE' } });
    const expired = draft({ draftExpiresAt: new Date(NOW.getTime() - 1) });
    const obsolete = draft({ state: 'obsolete' });
    for (const run of [rejected, expired, obsolete, draft({ state: 'sent' })]) {
      const response = await approve(run.id);
      expect(response.status).toBe(409);
      expect(response.body).toEqual({ error: { code: 'DRAFT_NOT_AVAILABLE' } });
    }
    expect((await reject(expired.id)).status).toBe(409);
    expect((await reject(obsolete.id)).status).toBe(409);
    expect(sends()).toHaveLength(0);
  });

  it('texto inválido é 400 e o rascunho continua pendente', async () => {
    const run = draft();
    for (const text of ['', '   ', 'a'.repeat(4097), 5]) expect((await approve(run.id, { text })).status).toBe(400);
    expect(run.state).toBe('draft');
    expect((await approve(run.id, { text: 'a'.repeat(4096) })).status).toBe(200);
  });

  it('identificador inexistente, não UUID e de outra conta: o mesmo 404', async () => {
    const run = draft();
    for (const id of [MISSING, 'nao-uuid']) {
      for (const response of [await approve(id), await reject(id)]) {
        expect(response.status).toBe(404);
        expect(response.body).toEqual({ error: { code: 'NOT_FOUND' } });
      }
    }
    for (const response of [await approve(run.id, {}, bia), await reject(run.id, bia)]) {
      expect(response.status).toBe(404);
    }
    expect(run.state).toBe('draft');
    expect(sends()).toHaveLength(0);
  });

  it('erros da 005 são repassados sem causa interna', async () => {
    evolution.instances.set(LINK, 'close');
    const closed = await approve(draft().id);
    expect(closed.status).toBe(409);
    expect(closed.body).toEqual({ error: { code: 'SESSION_NOT_CONNECTED' } });
    evolution.instances.set(LINK, 'open');
    const limiter = app.get(SendLimiter);
    limiter.allow = () => false;
    const limited = await approve(draft().id);
    expect(limited.status).toBe(429);
    expect(limited.body).toEqual({ error: { code: 'SEND_RATE_LIMIT' } });
    expect(sends()).toHaveLength(0);
  });

  it('falha da integração: 200 com send failed, sem repetir', async () => {
    evolution.routeStatus.set('POST /message/', 400);
    const run = draft();
    const response = await approve(run.id);
    expect(response.status).toBe(200);
    expect(response.body.send.state).toBe('failed');
    expect(run.state).toBe('failed');
    expect((await approve(run.id)).status).toBe(409);
  });

  it('sem sessão: 401', async () => {
    for (const response of [
      await call('get', '/api/agent/drafts', 'sessao=invalida'),
      await approve(MISSING, {}, 'sessao=invalida'),
      await reject(MISSING, 'sessao=invalida'),
    ]) {
      expect(response.status).toBe(401);
    }
  });
});
