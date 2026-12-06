// Resposta manual pela API, com a integração e o armazenamento falsos (contracts/http-api.md;
// FR-008, SC-006, US4.1 a US4.6). Somente dados sintéticos.
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { SendLimiter } from '../src/features/inbox/send-limiter.js';
import { EvolutionClient, TIMEOUTS } from '../src/integrations/evolution/index.js';
import { OPERATION_MS } from '../src/storage/index.js';
import { HEADER, seedAccount, signIn } from './accounts.js';
import { FakeEvolution } from './fake-evolution.js';
import { FakeStorage } from './fake-storage.js';
import { TEST_SECRETS, testEnv } from './test-env.js';

const evolution = new FakeEvolution(TEST_SECRETS.EVOLUTION_API_KEY);
const LINK = `wa-${'a'.repeat(32)}`;
const SEND = `POST /message/sendText/${LINK}`;
const NUMBER = '5511900000001';
const ORIGINAL = { ...TIMEOUTS };
const MISSING = '3f2b8c1e-6a4d-4b7e-9c10-0a1b2c3d4e5f';
const key = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const TEXT = 'SENTINELA-resposta';

describe('resposta manual pela API', () => {
  let storage: FakeStorage;
  let app: NestExpressApplication;
  let ana: string;
  let bia: string;
  let conversation: string;
  let clock: number;

  beforeAll(() => evolution.start());
  afterAll(() => evolution.stop());
  beforeEach(async () => {
    evolution.reset();
    Object.assign(TIMEOUTS, ORIGINAL);
    storage = new FakeStorage();
    app = await createApp(testEnv({ EVOLUTION_BASE_URL: evolution.url }), storage);
    await app.init();
    clock = Date.now();
    app.get(SendLimiter).clock = () => clock;
    await seedAccount(storage, { name: 'sentinela.ana', role: 'common' });
    await seedAccount(storage, { name: 'sentinela.bia', role: 'common' });
    [ana, bia] = await Promise.all(['sentinela.ana', 'sentinela.bia'].map((n) => signIn(app, n)));
    conversation = await receive(ana, 'sentinela.ana');
    await receive(bia, 'sentinela.bia');
    evolution.instances.set(LINK, 'open');
  });
  afterEach(async () => {
    Object.assign(TIMEOUTS, ORIGINAL);
    vi.restoreAllMocks();
    await app.close();
  });

  const call = (method: 'get' | 'post', path: string, as: string) =>
    request(app.getHttpServer())[method](path).set(...HEADER).set('cookie', as);
  const send = (id: string, body: unknown, as = ana) =>
    call('post', `/api/inbox/conversations/${id}/messages`, as).send(body as object);
  const reply = (n: number, text = TEXT, id = conversation) => send(id, { text, key: key(n) });
  const messages = async (id = conversation, as = ana) =>
    (await call('get', `/api/inbox/conversations/${id}/messages`, as)).body.items as {
      origin: string;
      text: string;
      send: { state: string; error?: string } | null;
    }[];
  const sends = () => evolution.calls.filter((item) => `${item.method} ${item.path}` === SEND);

  /** Aceita, vincula, e guarda uma mensagem recebida; devolve a conversa. */
  async function receive(as: string, name: string, number = NUMBER): Promise<string> {
    await call('post', '/api/inbox/accept', as).send({ version: 1 });
    const scope = storage.connections.scope(`id-${name}`)!;
    scope.settings.collectFrom = new Date(0);
    (scope.connection as { link?: object }).link = { name: name === 'sentinela.ana' ? LINK : `wa-${'b'.repeat(32)}`, state: 'linked' };
    const result = storage.inbox.collect(
      scope.connection,
      scope.settings,
      true,
      true,
      {
        externalId: `in-${name}-${number}`,
        fromMe: false,
        rawAt: new Date(Date.now() - 60_000),
        kind: 'text',
        text: 'SENTINELA-entrada',
        textTruncated: false,
        mediaBytes: null,
        chat: number.includes('@') ? { kind: 'group', jid: number, authorNumber: null, authorName: null } : { kind: 'direct', number, name: null },
      },
      new Date(),
    );
    expect(result.stored).toBe(true);
    return (await call('get', '/api/inbox/conversations', as)).body.items[0].id;
  }

  it('US4.1: sending até a confirmação e depois sent', async () => {
    const held = evolution.hold(SEND);
    const pending = reply(1).then((response) => response);
    await held.arrived;
    expect((await messages())[0]).toMatchObject({ origin: 'platform', text: TEXT, send: { state: 'sending' } });
    await held.respond();
    const response = await pending;
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ origin: 'platform', kind: 'text', text: TEXT, send: { state: 'sent' } });
    expect((await messages())[0]).toMatchObject({ text: TEXT, send: { state: 'sent' } });
    expect(sends().map((item) => item.body)).toEqual([{ number: NUMBER, text: TEXT }]);
  });

  it('US4.2: grupo é recusado sem acionar a integração', async () => {
    await receive(ana, 'sentinela.ana', '120363000000000001@g.us');
    const all = (await call('get', '/api/inbox/conversations', ana)).body.items as { id: string; kind: string }[];
    const id = all.find((item) => item.kind === 'group')!.id;
    const response = await reply(1, TEXT, id);
    expect(response.status).toBe(403);
    expect(response.body).toEqual({ error: { code: 'CONVERSATION_READ_ONLY' } });
    expect(sends()).toHaveLength(0);
  });

  describe('US4.3: falha', () => {
    it('recusa da integração: failed REJECTED e reenvio da mesma chave uma só vez', async () => {
      evolution.routeStatus.set('POST /message/', 400);
      const first = await reply(1);
      expect(first.status).toBe(200);
      expect(first.body.send).toEqual({ state: 'failed', error: 'REJECTED' });
      evolution.routeStatus.clear();
      const second = await reply(1);
      expect(second.body.send).toEqual({ state: 'sent' });
      const third = await reply(1);
      expect(third.body.send).toEqual({ state: 'sent' });
      expect(sends()).toHaveLength(2);
      expect(await messages()).toHaveLength(2);
    });

    it('integração fora no envio: failed INTEGRATION_UNAVAILABLE, sem repassar a causa', async () => {
      vi.spyOn(EvolutionClient.prototype, 'sendText').mockResolvedValue({
        outcome: 'failed',
        error: 'INTEGRATION_UNAVAILABLE',
      });
      const response = await reply(1);
      expect(response.status).toBe(200);
      expect(response.body.send).toEqual({ state: 'failed', error: 'INTEGRATION_UNAVAILABLE' });
      expect(JSON.stringify(response.body)).not.toContain('SENTINELA-CORPO');
    });
  });

  it('US4.4: prazo esgotado fica unconfirmed, sem reenvio, e o aviso posterior o confirma', async () => {
    TIMEOUTS.send = 50;
    const held = evolution.hold(SEND);
    const response = await reply(1);
    expect(response.status).toBe(200);
    expect(response.body.send).toEqual({ state: 'unconfirmed' });
    expect((await reply(1)).body.send).toEqual({ state: 'unconfirmed' });
    expect(sends()).toHaveLength(1);
    await held.execute();

    const scope = storage.connections.scope('id-sentinela.ana')!;
    const notice = storage.inbox.collect(
      scope.connection,
      scope.settings,
      true,
      true,
      {
        externalId: 'SENTINELA-ENVIO-1',
        fromMe: true,
        rawAt: new Date(),
        kind: 'text',
        text: TEXT,
        textTruncated: false,
        mediaBytes: null,
        chat: { kind: 'direct', number: NUMBER, name: null },
      },
      new Date(),
    );
    expect(notice.stored).toBe(true);
    const items = (await messages()).filter((item) => item.origin !== 'received');
    expect(items).toMatchObject([{ origin: 'platform', text: TEXT, send: { state: 'sent' } }]);
  });

  it('US4.5: clique duplo aciona a integração uma vez e guarda uma mensagem', async () => {
    const held = evolution.hold(SEND);
    const first = reply(1).then((response) => response);
    await held.arrived;
    const second = await reply(1);
    expect(second.status).toBe(200);
    expect(second.body.send).toEqual({ state: 'sending' });
    await held.respond();
    expect((await first).body.send).toEqual({ state: 'sent' });
    expect(sends()).toHaveLength(1);
    expect((await messages()).filter((item) => item.origin === 'platform')).toHaveLength(1);
  });

  describe('US4.6: recusas sem acionar a integração', () => {
    const refused = async (response: request.Response, status: number, code: string) => {
      expect(response.status).toBe(status);
      expect(response.body).toEqual({ error: { code } });
      expect(sends()).toHaveLength(0);
      expect((await messages()).filter((item) => item.origin === 'platform')).toHaveLength(0);
    };

    it.each([
      ['vazio', { text: '', key: key(1) }],
      ['só espaços', { text: '  \n ', key: key(1) }],
      ['4.097 caracteres', { text: 'a'.repeat(4097), key: key(1) }],
      ['sem texto', { key: key(1) }],
      ['texto que não é texto', { text: 5, key: key(1) }],
      ['chave inválida', { text: TEXT, key: 'x' }],
      ['sem chave', { text: TEXT }],
    ])('corpo %s: 400', async (_name, body) => {
      await refused(await send(conversation, body), 400, 'BAD_REQUEST');
    });

    it('4.096 caracteres é aceito', async () => {
      expect((await reply(1, 'a'.repeat(4096))).body.send).toEqual({ state: 'sent' });
    });

    it('sem vínculo: 409 SESSION_NOT_CONNECTED', async () => {
      delete (storage.connections.scope('id-sentinela.ana')!.connection as { link?: object }).link;
      await refused(await reply(1), 409, 'SESSION_NOT_CONNECTED');
    });

    it.each(['connecting', 'close'])('vínculo na integração em estado %s: 409', async (state) => {
      evolution.instances.set(LINK, state);
      await refused(await reply(1), 409, 'SESSION_NOT_CONNECTED');
    });

    it('integração fora ao consultar o estado: 503 INTEGRATION_UNAVAILABLE', async () => {
      evolution.routeStatus.set('GET /instance/connectionState/', 500);
      await refused(await reply(1), 503, 'INTEGRATION_UNAVAILABLE');
    });

    it('senha provisória: recusada pela guarda', async () => {
      await seedAccount(storage, { name: 'sentinela.nova', role: 'common', mustChangePassword: true });
      const cookie = await signIn(app, 'sentinela.nova');
      const response = await send(conversation, { text: TEXT, key: key(1) }, cookie);
      expect(response.status).toBe(403);
      expect(response.body).toEqual({ error: { code: 'PASSWORD_CHANGE_REQUIRED' } });
      expect(sends()).toHaveLength(0);
    });

    it('conta desativada: recusada pela guarda', async () => {
      storage.accounts.accounts.find((item) => item.name === 'sentinela.ana')!.active = false;
      const response = await reply(1);
      expect(response.status).toBe(401);
      expect(sends()).toHaveLength(0);
    });

    it('mesma chave com texto diferente: 409 SEND_KEY_REUSED', async () => {
      expect((await reply(1)).status).toBe(200);
      const response = await reply(1, 'SENTINELA-outro');
      expect(response.status).toBe(409);
      expect(response.body).toEqual({ error: { code: 'SEND_KEY_REUSED' } });
      expect(sends()).toHaveLength(1);
    });

    it('conversa inexistente, alheia ou fora do formato: 404', async () => {
      const theirs = (await call('get', '/api/inbox/conversations', bia)).body.items[0].id;
      for (const id of [MISSING, theirs, 'nao-e-uuid']) {
        await refused(await reply(1, TEXT, id), 404, 'NOT_FOUND');
      }
    });
  });

  describe('limite de 20 por minuto', () => {
    const tooMany = (response: request.Response) => {
      expect(response.status).toBe(429);
      expect(response.body).toEqual({ error: { code: 'SEND_RATE_LIMIT' } });
    };

    it('o 21º envio no minuto é recusado sem acionar; passado o minuto volta a aceitar', async () => {
      for (let n = 1; n <= 20; n += 1) expect((await reply(n)).status).toBe(200);
      tooMany(await reply(21));
      expect(sends()).toHaveLength(20);
      clock += 61_000;
      expect((await reply(22)).status).toBe(200);
    });

    it('recusa por validação não conta', async () => {
      for (let n = 0; n < 5; n += 1) expect((await reply(100 + n, '')).status).toBe(400);
      expect((await send(conversation, { text: TEXT, key: 'x' })).status).toBe(400);
      expect((await reply(100, TEXT, MISSING)).status).toBe(404);
      for (let n = 1; n <= 20; n += 1) expect((await reply(n)).status).toBe(200);
    });

    it('repetição de chave existente não conta', async () => {
      for (let n = 1; n <= 19; n += 1) expect((await reply(n)).status).toBe(200);
      for (let n = 0; n < 5; n += 1) expect((await reply(1)).status).toBe(200);
      expect((await reply(20)).status).toBe(200);
      tooMany(await reply(21));
    });

    it('recusa por limite conta', async () => {
      for (let n = 1; n <= 20; n += 1) expect((await reply(n)).status).toBe(200);
      clock += 30_000;
      tooMany(await reply(21));
      clock += 31_000;
      // Os 20 envios saíram da janela; a recusa de 30 s atrás ainda ocupa uma vaga.
      for (let n = 30; n < 49; n += 1) expect((await reply(n)).status).toBe(200);
      tooMany(await reply(50));
    });
  });

  it('a soma dos prazos do envio é de no máximo 40 s (SC-006)', () => {
    // Vínculo, `beginSend`, `finishSend` e acesso (armazenamento), estado e `sendText` (integração).
    const total = 4 * OPERATION_MS + ORIGINAL.state + ORIGINAL.send;
    expect(total).toBeLessThanOrEqual(40_000);
  });

  it('nada do conteúdo vai ao registro de saída', async () => {
    const spy = vi.spyOn(process.stdout, 'write');
    const err = vi.spyOn(process.stderr, 'write');
    evolution.routeStatus.set('POST /message/', 500);
    await reply(1);
    const written = [...spy.mock.calls, ...err.mock.calls].map((args) => String(args[0])).join('');
    expect(written).not.toContain(TEXT);
    expect(written).not.toContain(NUMBER);
  });
});
