// Leitura, retenção, apagar tudo e imagem da caixa de entrada pela API, com duas contas e o
// administrador (contracts/http-api.md; US1, US2.1, US2.2, US3.1, FR-005, FR-014, SC-002).
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import type { InboundMessage } from '../src/storage/index.js';
import { HEADER, seedAccount, signIn } from './accounts.js';
import { FakeEvolution } from './fake-evolution.js';
import { FakeStorage } from './fake-storage.js';
import { MESSAGE_DATA } from './notice-data.js';
import { TEST_SECRETS, testEnv } from './test-env.js';

const evolution = new FakeEvolution(TEST_SECRETS.EVOLUTION_API_KEY);
const MISSING = '3f2b8c1e-6a4d-4b7e-9c10-0a1b2c3d4e5f';
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000);

describe('rotas de leitura da caixa de entrada', () => {
  let storage: FakeStorage;
  let app: NestExpressApplication;
  let ana: string;
  let bia: string;
  let admin: string;

  beforeAll(() => evolution.start());
  afterAll(() => evolution.stop());
  beforeEach(async () => {
    evolution.reset();
    storage = new FakeStorage();
    app = await createApp(testEnv({ EVOLUTION_BASE_URL: evolution.url }), storage);
    await app.init();
    await seedAccount(storage, { name: 'sentinela.ana', role: 'common' });
    await seedAccount(storage, { name: 'sentinela.bia', role: 'common' });
    await seedAccount(storage, { name: 'sentinela.admin', role: 'administrator' });
    [ana, bia, admin] = await Promise.all(['sentinela.ana', 'sentinela.bia', 'sentinela.admin'].map((n) => signIn(app, n)));
  });
  afterEach(() => app.close());

  const call = (method: 'get' | 'put' | 'delete' | 'post', path: string, as: string) =>
    request(app.getHttpServer())[method](path).set(...HEADER).set('cookie', as);

  /** Guarda mensagens sintéticas na caixa da conta, como a coleta faria. */
  async function collect(as: string, name: string, messages: Partial<InboundMessage>[]) {
    await call('post', '/api/inbox/accept', as).send({ version: 1 });
    const id = `id-${name}`;
    const scope = storage.connections.scope(id)!;
    scope.settings.collectFrom = new Date(0);
    messages.forEach((message, index) => {
      const result = storage.inbox.collect(
        scope.connection,
        scope.settings,
        true,
        true,
        {
          externalId: `${name}-${index}`,
          fromMe: false,
          rawAt: minutesAgo(100 - index),
          kind: 'text',
          text: `SENTINELA-texto-${name}-${index}`,
          textTruncated: false,
          mediaBytes: null,
          chat: { kind: 'direct', number: '5511900000001', name: 'SENTINELA-contato' },
          ...message,
        },
        new Date(),
      );
      expect(result.stored).toBe(true);
    });
  }
  const other = (n: string): Partial<InboundMessage> => ({
    chat: { kind: 'direct', number: n, name: null },
  });

  describe('listas', () => {
    beforeEach(async () => {
      await collect(ana, 'sentinela.ana', [
        { text: 'primeira' },
        other('5511900000002'),
        { kind: 'image', text: 'legenda', image: { mime: 'image/jpeg', width: 10, height: 20, data: JPEG } },
        { kind: 'audio', text: null, mediaBytes: 500 },
        { text: 'quarta' },
      ]);
    });

    it('conversas: a mais recente primeiro, com a última mensagem e sem arquivo de imagem', async () => {
      const response = await call('get', '/api/inbox/conversations', ana);
      expect(response.status).toBe(200);
      expect(response.headers['cache-control']).toBe('no-store');
      expect(response.body.items.map((item: { number: string }) => item.number)).toEqual([
        '5511900000001',
        '5511900000002',
      ]);
      expect(response.body.items[0].last).toEqual({ kind: 'text', text: 'quarta', origin: 'received' });
      expect(response.body.next).toBeNull();
      expect(JSON.stringify(response.body)).not.toContain('data');
    });

    it('mensagens: das mais novas, com cursor e limite', async () => {
      const [{ id }] = (await call('get', '/api/inbox/conversations', ana)).body.items;
      const first = await call('get', `/api/inbox/conversations/${id}/messages?limit=2`, ana);
      expect(first.body.items.map((item: { text: string }) => item.text)).toEqual(['quarta', null]);
      expect(first.body.next).toEqual(expect.any(String));
      const second = await call(
        'get',
        `/api/inbox/conversations/${id}/messages?limit=2&before=${first.body.next}`,
        ana,
      );
      expect(second.body.items.map((item: { text: string }) => item.text)).toEqual(['legenda', 'primeira']);
      expect(second.body.next).toBeNull();
      expect(second.body.items[0].image).toEqual({ state: 'stored', width: 10, height: 20 });
    });

    it('contatos e mídias, com filtro de tipo', async () => {
      const contacts = await call('get', '/api/inbox/contacts', ana);
      expect(contacts.body.items.map((item: { number: string }) => item.number)).toEqual([
        '5511900000001',
        '5511900000002',
      ]);
      const all = await call('get', '/api/inbox/media', ana);
      expect(all.body.items.map((item: { kind: string }) => item.kind)).toEqual(['audio', 'image']);
      const images = await call('get', '/api/inbox/media?kind=image', ana);
      expect(images.body.items).toMatchObject([{ kind: 'image', caption: 'legenda', imageState: 'stored' }]);
    });

    it.each([['limit=0'], ['limit=x'], ['limit=1.5'], ['before=lixo'], ['kind=text'], ['kind=outro']])(
      'consulta %s: 400',
      async (query) => {
        const response = await call('get', `/api/inbox/media?${query}`, ana);
        expect(response.status).toBe(400);
        expect(response.body).toEqual({ error: { code: 'BAD_REQUEST' } });
      },
    );

    it('limite acima de 100 vale 100', async () => {
      expect((await call('get', '/api/inbox/conversations?limit=5000', ana)).status).toBe(200);
    });

    it('imagem: tipo detectado e cabeçalhos de entrega', async () => {
      const [{ messageId }] = (await call('get', '/api/inbox/media?kind=image', ana)).body.items;
      const response = await call('get', `/api/inbox/images/${messageId}`, ana).buffer(true).parse((res, done) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => done(null, Buffer.concat(chunks)));
      });
      expect(response.status).toBe(200);
      expect(response.headers['content-type']).toBe('image/jpeg');
      expect(response.headers['x-content-type-options']).toBe('nosniff');
      expect(response.headers['content-security-policy']).toBe("default-src 'none'; sandbox");
      expect(response.headers['cache-control']).toBe('no-store');
      expect(response.headers['content-disposition']).toBe('inline; filename="image"');
      expect(response.body).toEqual(JPEG);
    });
  });

  describe('isolamento (SC-002)', () => {
    let conversation: string;
    let image: string;

    beforeEach(async () => {
      await collect(ana, 'sentinela.ana', [
        { kind: 'image', text: 'x', image: { mime: 'image/jpeg', width: 1, height: 1, data: JPEG } },
      ]);
      await collect(bia, 'sentinela.bia', [{ text: 'da bia' }]);
      conversation = (await call('get', '/api/inbox/conversations', ana)).body.items[0].id;
      image = (await call('get', '/api/inbox/media', ana)).body.items[0].messageId;
    });

    it('item alheio, inexistente e fora do formato: o mesmo 404', async () => {
      const paths = (id: string) => [`/api/inbox/conversations/${id}/messages`, `/api/inbox/images/${id}`];
      const seen = new Set<string>();
      for (const id of [conversation, image, MISSING, 'nao-e-uuid']) {
        for (const path of paths(id)) {
          if ((id === conversation && path.includes('images')) || (id === image && path.includes('conversations'))) {
            const own = await call('get', path, ana);
            expect(own.status).toBe(404);
          }
          const response = await call('get', path, bia);
          expect(response.status).toBe(404);
          seen.add(JSON.stringify(response.body));
        }
      }
      expect([...seen]).toEqual([JSON.stringify({ error: { code: 'NOT_FOUND' } })]);
    });

    it('cada conta lista só o que é dela; o administrador lê 0 itens da conta comum', async () => {
      for (const path of ['conversations', 'contacts', 'media']) {
        const mine = await call('get', `/api/inbox/${path}`, bia);
        expect(JSON.stringify(mine.body)).not.toContain(conversation);
        expect(mine.body.items).toHaveLength(path === 'media' ? 0 : 1);
        expect((await call('get', `/api/inbox/${path}`, admin)).body.items).toEqual([]);
      }
    });

    it('apagar tudo de uma conta não toca a outra', async () => {
      expect((await call('delete', '/api/inbox/history', ana).send({ confirm: true })).status).toBe(204);
      expect((await call('get', '/api/inbox/conversations', ana)).body.items).toEqual([]);
      expect((await call('get', '/api/inbox/conversations', bia)).body.items).toHaveLength(1);
    });
  });

  describe('retenção e apagar tudo', () => {
    const overview = async () => (await call('get', '/api/inbox', ana)).body.retentionDays;

    it.each([[0], [181], [1.5], ['30'], [null], [undefined]])('prazo %s: 400 e nada muda', async (days) => {
      const response = await call('put', '/api/inbox/retention', ana).send({ days, confirm: true });
      expect(response.status).toBe(400);
      expect(response.body).toEqual({ error: { code: 'BAD_REQUEST' } });
      expect(await overview()).toBe(30);
    });

    it.each([[1], [180]])('prazo %s: aceito', async (days) => {
      expect((await call('put', '/api/inbox/retention', ana).send({ days, confirm: true })).status).toBe(204);
      expect(await overview()).toBe(days);
    });

    it('reduzir exige confirmação; aumentar e repetir, não', async () => {
      const refused = await call('put', '/api/inbox/retention', ana).send({ days: 7 });
      expect(refused.status).toBe(409);
      expect(refused.body).toEqual({ error: { code: 'CONFIRMATION_REQUIRED' } });
      expect(await overview()).toBe(30);
      expect((await call('put', '/api/inbox/retention', ana).send({ days: 30 })).status).toBe(204);
      expect((await call('put', '/api/inbox/retention', ana).send({ days: 90 })).status).toBe(204);
      expect((await call('put', '/api/inbox/retention', ana).send({ days: 7, confirm: true })).status).toBe(204);
      expect(await overview()).toBe(7);
    });

    it('a redução esconde o que passou do novo prazo; o aumento não traz de volta', async () => {
      await collect(ana, 'sentinela.ana', [{ rawAt: new Date(Date.now() - 3 * 86_400_000) }]);
      const total = async () => (await call('get', '/api/inbox/conversations', ana)).body.items.length;
      expect(await total()).toBe(1);
      await call('put', '/api/inbox/retention', ana).send({ days: 1, confirm: true });
      expect(await total()).toBe(0);
      await storage.inbox.purge(new Date());
      await call('put', '/api/inbox/retention', ana).send({ days: 30 });
      expect(await total()).toBe(0);
    });

    it('apagar tudo exige confirmação verdadeira', async () => {
      await collect(ana, 'sentinela.ana', [{}]);
      for (const body of [{}, { confirm: false }, { confirm: 'true' }]) {
        const response = await call('delete', '/api/inbox/history', ana).send(body);
        expect(response.status).toBe(409);
        expect(response.body).toEqual({ error: { code: 'CONFIRMATION_REQUIRED' } });
      }
      expect((await call('get', '/api/inbox/conversations', ana)).body.items).toHaveLength(1);
      expect((await call('delete', '/api/inbox/history', ana).send({ confirm: true })).status).toBe(204);
      expect((await call('get', '/api/inbox/conversations', ana)).body.items).toEqual([]);
      // Preserva o aceite e a retenção.
      const state = (await call('get', '/api/inbox', ana)).body;
      expect(state).toMatchObject({ accepted: true, retentionDays: 30 });
    });

    it('acesso encerrado: 401 e nada muda', async () => {
      const old = ana;
      await call('delete', '/api/session', ana);
      ana = await signIn(app, 'sentinela.ana');
      expect((await call('put', '/api/inbox/retention', old).send({ days: 90 })).status).toBe(401);
      expect((await call('delete', '/api/inbox/history', old).send({ confirm: true })).status).toBe(401);
      expect(await overview()).toBe(30);
    });
  });

  describe('conta desativada (US2.7, FR-011, SC-004)', () => {
    const LINK = `wa-${'ef'.repeat(16)}`;
    const notify = (id: string, timestamp: number) =>
      request(app.getHttpServer())
        .post('/webhooks/evolution')
        .set('x-webhook-secret', TEST_SECRETS.WEBHOOK_SECRET)
        .send({
          event: 'messages.upsert',
          instance: LINK,
          date_time: 'x',
          data: { ...MESSAGE_DATA, key: { ...MESSAGE_DATA.key, id }, messageTimestamp: timestamp },
        });
    const now = () => Math.floor(Date.now() / 1000);
    const anaId = () => 'id-sentinela.ana';
    const items = async (as: string) => (await call('get', '/api/inbox/conversations', as)).body.items;

    it('não lê com o acesso encerrado; reativada, lê o guardado e coleta só o posterior', async () => {
      await collect(ana, 'sentinela.ana', [{ text: 'guardada' }]);
      const connection = storage.connections.list.find((item) => item.accountId === anaId())!;
      connection.link = { name: LINK, state: 'linked' };
      await storage.accounts.setActive(anaId(), false);
      for (const path of ['', '/conversations', '/contacts', '/media']) {
        expect((await call('get', `/api/inbox${path}`, ana)).status).toBe(401);
      }
      // Desativada: o aviso só conta, nada é guardado.
      const saved = storage.inbox.saved.length;
      const total = storage.connections.read(anaId()).total;
      expect((await notify('desativada', now() + 5)).status).toBe(200);
      expect(storage.inbox.saved).toHaveLength(saved);
      expect(storage.connections.read(anaId()).total).toBe(total + 1);
      await storage.accounts.setActive(anaId(), true);
      ana = await signIn(app, 'sentinela.ana');
      expect(await items(ana)).toHaveLength(1);
      expect((await notify('anterior', now() - 120)).status).toBe(200);
      expect(storage.inbox.saved).toHaveLength(saved);
      expect((await notify('posterior', now() + 5)).status).toBe(200);
      expect(storage.inbox.saved).toHaveLength(saved + 1);
      const messages = (await call('get', `/api/inbox/conversations/${(await items(ana))[0].id}/messages`, ana)).body.items;
      expect(messages.map((message: { text: string }) => message.text)).toEqual(expect.arrayContaining(['guardada', 'SENTINELA-CONTEUDO']));
    });
  });

  it('armazenamento fora: 503 sem detalhes', async () => {
    storage.available = false;
    for (const path of ['conversations', 'contacts', 'media', `conversations/${MISSING}/messages`, `images/${MISSING}`]) {
      const response = await call('get', `/api/inbox/${path}`, ana);
      expect(response.status).toBe(503);
      expect(response.body).toEqual({ error: { code: 'STORAGE_UNAVAILABLE' } });
    }
  });
});
