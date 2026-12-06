import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { CURRENT_ACCEPT_VERSION } from '../src/storage/index.js';
import { HEADER, signedIn } from './accounts.js';
import { captureOutput, type Capture } from './capture-output.js';
import { FakeEvolution } from './fake-evolution.js';
import { FakeStorage } from './fake-storage.js';
import { TEST_SECRETS, testEnv } from './test-env.js';

const HOUR = 3_600_000;
const GROUP = '120363000000000001@g.us';
const MB = 1024 * 1024;
const FORBIDDEN = /SENTINELA|5511900000001/;

/** Horário bruto sempre no futuro próximo: a mensagem vale `min(bruto, chegada)` e passa do início da coleta. */
const stamp = () => Math.floor(Date.now() / 1000) + 5;

/** PNG sintético de 1x1 completado com zeros até `size` bytes. */
function png(size: number): Buffer {
  const head = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(head);
  head.writeUInt32BE(13, 8);
  head.write('IHDR', 12, 'ascii');
  head.writeUInt32BE(1, 16);
  head.writeUInt32BE(1, 20);
  return Buffer.concat([head, Buffer.alloc(Math.max(0, size - head.length))]);
}

describe('ingestão de mensagens pelo aviso (US1, FR-001 a FR-003, FR-014, FR-018)', () => {
  const evolution = new FakeEvolution(TEST_SECRETS.EVOLUTION_API_KEY);
  let storage: FakeStorage;
  let app: NestExpressApplication;
  let capture: Capture;
  let cookie: string;

  beforeAll(() => evolution.start());
  afterAll(() => evolution.stop());
  beforeEach(async () => {
    evolution.reset();
    storage = new FakeStorage();
    app = await createApp(testEnv({ EVOLUTION_BASE_URL: evolution.url }), storage);
    await app.init();
    capture = captureOutput();
    cookie = await signedIn(app, storage);
  });
  afterEach(async () => {
    const output = capture.text();
    capture.restore();
    await app.close();
    expect(output).not.toMatch(FORBIDDEN);
  });

  const accept = () =>
    request(app.getHttpServer())
      .post('/api/inbox/accept')
      .set(...HEADER)
      .set('cookie', cookie)
      .send({ version: CURRENT_ACCEPT_VERSION });

  const data = (id: string, overrides: Record<string, unknown> = {}) => ({
    key: { id, remoteJid: '5511900000001@s.whatsapp.net', fromMe: false },
    pushName: 'SENTINELA-NOME',
    messageType: 'conversation',
    messageTimestamp: stamp(),
    message: { conversation: 'SENTINELA-TEXTO' },
    ...overrides,
  });

  const post = (body: unknown, instance = 'operator') =>
    request(app.getHttpServer())
      .post('/webhooks/evolution')
      .set('x-webhook-secret', TEST_SECRETS.WEBHOOK_SECRET)
      .set('content-type', 'application/json')
      .send(typeof body === 'string' ? body : JSON.stringify({ event: 'messages.upsert', instance, date_time: 'x', ...(body as object) }));

  const notice = (value: unknown, instance?: string) => post({ data: value }, instance);

  const total = async () =>
    (await request(app.getHttpServer()).get('/api/whatsapp/notices').set('cookie', cookie)).body.total;

  describe('coleta', () => {
    it('com o aceite, guarda a mensagem, o contato e a conversa, e conta o aviso', async () => {
      expect((await accept()).status).toBe(204);
      expect((await notice(data('m1'))).status).toBe(200);
      expect(storage.inbox.messages).toMatchObject([
        { externalId: 'm1', origin: 'received', kind: 'text', text: 'SENTINELA-TEXTO' },
      ]);
      expect(storage.inbox.contacts).toMatchObject([{ number: '5511900000001', name: 'SENTINELA-NOME' }]);
      expect(storage.inbox.conversations).toHaveLength(1);
      expect(await total()).toBe(1);
    });

    it('sem o aceite, conta o aviso e não guarda nada', async () => {
      expect((await notice(data('m1'))).status).toBe(200);
      expect(storage.inbox.messages).toEqual([]);
      expect(await total()).toBe(1);
    });

    it('a mesma mensagem repetida não duplica nem conta de novo', async () => {
      await accept();
      await notice(data('m1'));
      expect((await notice(data('m1'))).status).toBe(200);
      expect(storage.inbox.messages).toHaveLength(1);
      expect(await total()).toBe(1);
    });

    it('mensagem enviada pelo celular da própria conta tem origem phone', async () => {
      await accept();
      const key = { id: 'm2', remoteJid: '5511900000001@s.whatsapp.net', fromMe: true };
      await notice(data('m2', { key }));
      expect(storage.inbox.messages[0]).toMatchObject({ origin: 'phone' });
    });

    it('anterior ao início da coleta não é guardada', async () => {
      await accept();
      await notice(data('velha', { messageTimestamp: 1_000 }));
      expect(storage.inbox.messages).toEqual([]);
    });

    it('protocolo, status e canal só contam; tipo desconhecido é guardado como não suportado', async () => {
      await accept();
      const status = { key: { id: 's1', remoteJid: 'status@broadcast', fromMe: false } };
      const protocol = { message: { protocolMessage: { type: 0 } } };
      expect((await notice(data('s1', status))).status).toBe(200);
      expect((await notice(data('p1', protocol))).status).toBe(200);
      expect(storage.inbox.messages).toEqual([]);
      await notice(data('u1', { message: { novidadeMessage: {} } }));
      expect(storage.inbox.messages[0]).toMatchObject({ kind: 'unsupported', text: null });
      expect(await total()).toBe(3);
    });
  });

  describe('recusas', () => {
    it('data inválida: 400, nada guardado nem contado', async () => {
      await accept();
      for (const bad of [
        {},
        data('x', { key: { remoteJid: '5511900000001@s.whatsapp.net', fromMe: false } }),
        data('x', { messageTimestamp: 'agora' }),
        data('x', { message: undefined }),
      ]) {
        const response = await notice(bad);
        expect(response.status).toBe(400);
        expect(response.body).toEqual({ error: { code: 'BAD_REQUEST' } });
        expect(response.text).not.toMatch(FORBIDDEN);
      }
      expect(storage.inbox.messages).toEqual([]);
      expect(await total()).toBe(0);
    });

    it('instância sem vínculo: 404, nada guardado', async () => {
      await accept();
      const response = await notice(data('m1'), 'wa-' + 'c'.repeat(32));
      expect(response.status).toBe(404);
      expect(storage.inbox.messages).toEqual([]);
    });

    it('armazenamento fora: 503, nada guardado nem contado', async () => {
      await accept();
      storage.available = false;
      const response = await notice(data('m1'));
      expect(response.status).toBe(503);
      expect(response.body).toEqual({ error: { code: 'STORAGE_UNAVAILABLE' } });
      storage.available = true;
      expect(storage.inbox.messages).toEqual([]);
      expect(await total()).toBe(0);
    });

    it('corpo de 24 MB é aceito; acima, 413 sem guardar nem contar, e o aviso seguinte funciona', async () => {
      await accept();
      const big = (size: number) => data('grande', { extra: 'x'.repeat(size) });
      expect((await notice(big(23.5 * MB))).status).toBe(200);
      expect(storage.inbox.messages).toHaveLength(1);
      const refused = await notice(data('grande2', { extra: 'x'.repeat(24 * MB) }));
      expect(refused.status).toBe(413);
      expect(refused.body).toEqual({ error: { code: 'PAYLOAD_TOO_LARGE' } });
      expect(storage.inbox.messages).toHaveLength(1);
      expect(await total()).toBe(1);
      expect((await notice(data('depois'))).status).toBe(200);
      expect(storage.inbox.messages).toHaveLength(2);
    });
  });

  describe('imagens (FR-014, FR-018)', () => {
    const image = (id: string, bytes: Buffer | null, declared?: number, mimetype = 'image/png') =>
      data(id, {
        messageType: 'imageMessage',
        message: {
          imageMessage: { mimetype, caption: 'SENTINELA-LEGENDA', fileLength: declared },
          ...(bytes && { base64: bytes.toString('base64') }),
        },
      });

    it('imagem de 2 MB é guardada, com a legenda', async () => {
      await accept();
      expect((await notice(image('i1', png(2 * MB)))).status).toBe(200);
      expect(storage.inbox.messages[0]).toMatchObject({
        kind: 'image',
        text: 'SENTINELA-LEGENDA',
        mediaState: 'stored',
        imageMime: 'image/png',
        imageBytes: 2 * MB,
      });
    });

    it.each([
      ['acima de 2 MB', () => image('i2', png(2 * MB + 1)), 'too_large'],
      ['tamanho declarado acima de 2 MB', () => image('i3', png(100), 3 * MB), 'too_large'],
      ['sem o arquivo na entrega', () => image('i4', null), 'not_delivered'],
      ['conteúdo que não é imagem', () => image('i5', Buffer.from('SENTINELA-NAO-IMAGEM')), 'not_image'],
      ['tipo declarado divergente', () => image('i6', png(100), undefined, 'image/jpeg'), 'not_image'],
    ])('%s: a mensagem fica, a imagem não', async (_name, build, reason) => {
      await accept();
      expect((await notice(build())).status).toBe(200);
      expect(storage.inbox.messages[0]).toMatchObject({
        kind: 'image',
        text: 'SENTINELA-LEGENDA',
        mediaState: 'not_stored',
        mediaReason: reason,
        image: null,
      });
    });
  });

  describe('nome do grupo', () => {
    const groupMessage = (id: string) =>
      data(id, { key: { id, remoteJid: GROUP, fromMe: false, participant: '5511900000002@s.whatsapp.net' } });
    const lookups = () => evolution.routes().filter((route) => route.includes('findGroupInfos'));

    it('é obtido depois de guardar a mensagem e só renovado se faltar ou passar de 1 hora', async () => {
      await accept();
      evolution.groups.set(GROUP, 'SENTINELA-GRUPO');
      expect((await notice(groupMessage('g1'))).status).toBe(200);
      expect(storage.inbox.conversations[0]).toMatchObject({ groupJid: GROUP, groupName: 'SENTINELA-GRUPO' });
      expect(lookups()).toHaveLength(1);

      await notice(groupMessage('g2'));
      expect(lookups()).toHaveLength(1);

      const [conversation] = storage.inbox.conversations;
      conversation!.groupNameAt = new Date(Date.now() - HOUR - 1000);
      evolution.groups.set(GROUP, 'SENTINELA-GRUPO-NOVO');
      await notice(groupMessage('g3'));
      expect(lookups()).toHaveLength(2);
      expect(conversation!.groupName).toBe('SENTINELA-GRUPO-NOVO');
    });

    it('falha da consulta é ignorada: 200, mensagem guardada, sem nome', async () => {
      await accept();
      evolution.routeStatus.set('GET /group/', 500);
      expect((await notice(groupMessage('g1'))).status).toBe(200);
      expect(storage.inbox.messages).toHaveLength(1);
      expect(storage.inbox.conversations[0]).toMatchObject({ groupName: null });
    });

    it('sem coleta não consulta a integração', async () => {
      evolution.groups.set(GROUP, 'SENTINELA-GRUPO');
      await notice(groupMessage('g1'));
      expect(lookups()).toEqual([]);
    });
  });
});
