import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { captureOutput, type Capture } from './capture-output.js';
import { TEST_SECRETS, testEnv } from './test-env.js';

/** Aviso sintético no formato da Evolution, com marcadores nos campos que devem ser descartados. */
const notice = (overrides: Record<string, unknown> = {}) => ({
  event: 'messages.upsert',
  instance: 'operator',
  data: {
    key: { remoteJid: '00000000000@s.whatsapp.net' },
    pushName: 'SENTINELA-NOME',
    message: { conversation: 'SENTINELA-CONTEUDO' },
  },
  date_time: 'SENTINELA-HORARIO',
  sender: '00000000000@s.whatsapp.net',
  apikey: 'SENTINELA-APIKEY',
  server_url: 'http://SENTINELA-URL',
  destination: 'SENTINELA-DESTINO',
  ...overrides,
});

const FORBIDDEN = /SENTINELA|00000000000/;

describe('avisos da Evolution', () => {
  let folder: string;
  let app: NestExpressApplication;
  let capture: Capture;
  let cookie: string;

  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'webhook-'));
    app = await createApp(testEnv({ DATA_DIR: folder }));
    await app.init();
    capture = captureOutput();
    const login = await request(app.getHttpServer())
      .post('/api/operator/session')
      .set('x-requested-with', 'whatsapp-agent')
      .send({ secret: TEST_SECRETS.OPERATOR_SECRET });
    cookie = String(login.headers['set-cookie']).split(';')[0] as string;
  });

  afterEach(async () => {
    const output = capture.text();
    capture.restore();
    await app.close();
    await rm(folder, { recursive: true, force: true });
    expect(output).not.toMatch(FORBIDDEN);
  });

  function send(body: unknown, secret: string | null = TEST_SECRETS.WEBHOOK_SECRET) {
    const pending = request(app.getHttpServer())
      .post('/webhooks/evolution')
      .set('content-type', 'application/json');
    if (secret !== null) pending.set('x-webhook-secret', secret);
    return pending.send(typeof body === 'string' ? body : JSON.stringify(body));
  }

  async function notices() {
    const response = await request(app.getHttpServer())
      .get('/api/whatsapp/notices')
      .set('cookie', cookie);
    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.text).not.toMatch(FORBIDDEN);
    return response.body;
  }

  async function expectRejected(pending: ReturnType<typeof send>, status: number, code: string) {
    const response = await pending;
    expect(response.status).toBe(status);
    expect(response.body).toEqual({ error: { code } });
    expect(response.text).not.toMatch(FORBIDDEN);
    expect((await notices()).total).toBe(0);
  }

  it('aceita aviso autenticado e guarda só tipo, horário e quantidade', async () => {
    const response = await send(notice());
    expect(response.status).toBe(200);
    expect(response.text).not.toMatch(FORBIDDEN);
    await send(notice());
    await send(notice({ event: 'connection.update', data: [] }));

    const result = await notices();
    const instant = expect.stringMatching(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/);
    expect(result).toEqual({
      total: 3,
      lastReceivedAt: instant,
      types: {
        'messages.upsert': { count: 2, lastReceivedAt: instant },
        'connection.update': { count: 1, lastReceivedAt: instant },
      },
    });
    expect(await readFile(join(folder, 'notices.json'), 'utf8')).not.toMatch(FORBIDDEN);
  });

  it('tipo desconhecido, mas válido, conta em other', async () => {
    expect((await send(notice({ event: 'sentinela.tipo-novo_x' }))).status).toBe(200);
    const result = await notices();
    expect(Object.keys(result.types)).toEqual(['other']);
    expect(await readFile(join(folder, 'notices.json'), 'utf8')).not.toContain('sentinela');
  });

  for (const [name, secret] of [
    ['ausente', null],
    ['vazio', ''],
    ['errado', 'SENTINELA-errado'],
    ['da chave da Evolution', TEST_SECRETS.EVOLUTION_API_KEY],
  ] as const) {
    it(`segredo ${name} → 401`, async () => {
      await expectRejected(send(notice(), secret), 401, 'UNAUTHORIZED');
    });
  }

  it('sem segredo, o corpo nem é interpretado', async () => {
    await expectRejected(send('{SENTINELA', null), 401, 'UNAUTHORIZED');
  });

  const invalid: [string, unknown][] = [
    ['JSON malformado', '{"event": SENTINELA-CONTEUDO'],
    ['corpo em lista', [notice()]],
    ['event ausente', notice({ event: undefined })],
    ['event não textual', notice({ event: ['messages.upsert'] })],
    ['event em maiúsculas', notice({ event: 'MESSAGES_UPSERT' })],
    ['event com texto livre', notice({ event: 'SENTINELA livre' })],
    ['event longo demais', notice({ event: 'a'.repeat(65) })],
    ['outra instância', notice({ instance: 'SENTINELA' })],
    ['data ausente', notice({ data: undefined })],
    ['data nulo', notice({ data: null })],
    ['data textual', notice({ data: 'SENTINELA' })],
    ['date_time ausente', notice({ date_time: undefined })],
    ['date_time numérico', notice({ date_time: 1 })],
  ];
  for (const [name, body] of invalid) {
    it(`${name} → 400`, async () => {
      await expectRejected(send(body), 400, 'BAD_REQUEST');
    });
  }

  it('corpo que não é declarado como JSON → 400', async () => {
    const pending = request(app.getHttpServer())
      .post('/webhooks/evolution')
      .set('x-webhook-secret', TEST_SECRETS.WEBHOOK_SECRET)
      .set('content-type', 'text/plain')
      .send(JSON.stringify(notice()));
    await expectRejected(pending, 400, 'BAD_REQUEST');
  });

  it('aceita corpo grande dentro de 5 MB', async () => {
    const body = notice({ data: { media: 'x'.repeat(4.9 * 1024 * 1024) } });
    expect((await send(body)).status).toBe(200);
  });

  it('acima de 5 MB → 413', async () => {
    const body = notice({ data: { media: 'x'.repeat(5 * 1024 * 1024) } });
    await expectRejected(send(body), 413, 'PAYLOAD_TOO_LARGE');
  });

  it('o limite de 5 MB vale só para o webhook', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/operator/session')
      .set('x-requested-with', 'whatsapp-agent')
      .send({ secret: 'x'.repeat(100 * 1024) });
    expect(response.status).toBe(413);
  });

  it('o aviso não exige cabeçalho de interface nem cookie, e não há rota em /api', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/webhooks/evolution')
      .set('x-requested-with', 'whatsapp-agent')
      .set('x-webhook-secret', TEST_SECRETS.WEBHOOK_SECRET)
      .send(notice());
    expect(response.status).toBe(404);
    expect((await notices()).total).toBe(0);
  });
});
