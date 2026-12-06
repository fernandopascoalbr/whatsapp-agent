// Ninguém alcança a conexão de outra conta (US2.1 a US2.3, FR-005, FR-014, SC-001, SC-002).
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { ADMIN, HEADER, seedAccount, type Seed, signIn } from './accounts.js';
import { captureOutput, type Capture } from './capture-output.js';
import { FakeEvolution } from './fake-evolution.js';
import { MESSAGE_DATA } from './notice-data.js';
import { FakeStorage } from './fake-storage.js';
import { TEST_SECRETS, testEnv } from './test-env.js';

type Method = 'get' | 'post' | 'delete';
const OPERATIONS: readonly (readonly [Method, string])[] = [
  ['get', '/api/whatsapp/session'],
  ['get', '/api/whatsapp/notices'],
  ['post', '/api/whatsapp/session/pairing'],
  ['delete', '/api/whatsapp/session'],
];
const EMPTY = { total: 0, lastReceivedAt: null, types: {} };
const A = 'sentinela.ana';
const B = 'sentinela.bia';

describe('isolamento entre contas', () => {
  const evolution = new FakeEvolution(TEST_SECRETS.EVOLUTION_API_KEY);
  let storage: FakeStorage;
  let app: NestExpressApplication;
  let capture: Capture;

  beforeAll(() => evolution.start());
  afterAll(() => evolution.stop());

  beforeEach(async () => {
    evolution.reset();
    storage = new FakeStorage();
    app = await createApp(testEnv({ EVOLUTION_BASE_URL: evolution.url }), storage);
    await app.init();
    capture = captureOutput();
  });

  afterEach(async () => {
    const output = capture.text();
    capture.restore();
    await app.close();
    expect(output).not.toMatch(/sentinela|wa-[0-9a-f]{32}/i);
  });

  interface Member {
    id: string;
    name: string;
    cookie: string;
  }

  async function member(seed: Seed & { name: string }): Promise<Member> {
    const { id, name } = await seedAccount(storage, seed);
    return { id, name, cookie: await signIn(app, name) };
  }

  const everyone = async () => ({
    admin: await member({ name: ADMIN }),
    a: await member({ name: A, role: 'common' }),
    b: await member({ name: B, role: 'common' }),
  });

  function call(method: Method, path: string, { cookie }: Member) {
    const server = request(app.getHttpServer());
    return server[method](path)
      .set(...HEADER)
      .set('cookie', cookie);
  }

  const linkOf = ({ id }: Member) =>
    storage.connections.list.find((connection) => connection.accountId === id)?.link;
  const snapshot = ({ id }: Member) =>
    structuredClone(storage.connections.list.find((connection) => connection.accountId === id));

  async function connected(account: Member) {
    expect((await call('post', '/api/whatsapp/session/pairing', account)).status).toBe(200);
    const { name } = linkOf(account)!;
    evolution.instances.set(name, 'open');
    return name;
  }

  const notify = (instance: string) =>
    request(app.getHttpServer())
      .post('/webhooks/evolution')
      .set('x-webhook-secret', TEST_SECRETS.WEBHOOK_SECRET)
      .send({ event: 'messages.upsert', instance, data: MESSAGE_DATA, date_time: 'SENTINELA-HORARIO' });

  it('US2.1: cada um vê somente o próprio estado, QR code e avisos', async () => {
    const { admin, a, b } = await everyone();
    evolution.instances.set('operator', 'close');
    const name = await connected(a);
    await notify(name);
    expect((await call('get', '/api/whatsapp/session', a)).body).toEqual({ state: 'connected' });
    for (const other of [b, admin]) {
      expect((await call('get', '/api/whatsapp/session', other)).body).toEqual({
        state: 'disconnected',
      });
      expect((await call('get', '/api/whatsapp/notices', other)).body).toEqual(EMPTY);
    }
    expect((await call('get', '/api/whatsapp/notices', a)).body.total).toBe(1);
  });

  for (const [method, path] of OPERATIONS) {
    it(`${method.toUpperCase()} ${path}: indicar outra conta, por qualquer meio, não muda nada (US2.2)`, async () => {
      const { admin, a, b } = await everyone();
      evolution.instances.set('operator', 'open');
      const name = await connected(a);
      await notify(name);
      await notify('operator');
      const untouched = snapshot(a);

      for (const actor of [b, admin]) {
        const mine = actor === admin ? 'operator' : undefined;
        const answers: unknown[] = [];
        // A conta indicada existe e tem vínculo, ou nem existe: a resposta é a mesma.
        for (const target of [
          { id: a.id, name: a.name, link: name },
          { id: 'id-inexistente', name: 'sentinela.ninguem', link: `wa-${'0'.repeat(32)}` },
        ]) {
          // Cada tentativa parte do mesmo ponto.
          const own = storage.connections.list.find((item) => item.accountId === actor.id);
          if (own && mine) own.link = { name: mine, state: 'linked' };
          else if (own) delete own.link;
          for (const key of [...evolution.instances.keys()]) {
            if (key !== name && key !== 'operator') evolution.instances.delete(key);
          }
          evolution.instances.set('operator', 'close');
          evolution.calls = [];

          const query = new URLSearchParams({
            account: target.name,
            accountId: target.id,
            connection: target.link,
            instance: target.link,
          });
          const pending = call(method, `${path}?${query}`, actor)
            .set('x-account-id', target.id)
            .set('x-connection', target.link)
            .set('x-instance', target.link);
          if (method !== 'get') {
            pending.send({
              name: target.name,
              accountId: target.id,
              connection: target.link,
              instance: target.link,
            });
          }
          const response = await pending;
          expect([200, 204]).toContain(response.status);
          expect(response.text).not.toContain(name);
          expect(response.text).not.toContain(a.id);
          answers.push([response.status, response.body]);
          expect(evolution.routes().join()).not.toContain(name);
          expect(evolution.routes().join()).not.toContain(target.link);
          expect(snapshot(a)).toEqual(untouched);
          expect(evolution.instances.get(name)).toBe('open');
        }
        expect(answers[1]).toEqual(answers[0]);
      }
    });

    it(`${method.toUpperCase()} ${path}: não há rota que receba conta ou conexão`, async () => {
      const { a, b } = await everyone();
      for (const suffix of [a.id, a.name]) {
        expect((await call(method, `${path}/${suffix}`, b)).status).toBe(404);
      }
      expect(evolution.calls).toEqual([]);
    });
  }

  it('SC-001: três contas conectadas; cada aviso aparece somente na conta certa', async () => {
    const accounts = Object.values(await everyone());
    const names: string[] = [];
    evolution.instances.set('operator', 'close');
    for (const account of accounts) names.push(await connected(account));
    expect(new Set(names).size).toBe(3);
    const sent = names.flatMap((name, index) => Array.from({ length: index + 1 }, () => name));
    const responses = await Promise.all(sent.map((name) => notify(name)));
    for (const response of responses) expect(response.status).toBe(200);
    for (const [index, account] of accounts.entries()) {
      expect((await call('get', '/api/whatsapp/notices', account)).body.total).toBe(index + 1);
    }
  });

  it('US2.7: o acesso de A com o nome de B não lê nem altera nada de B', async () => {
    const { a, b } = await everyone();
    const name = await connected(b);
    await notify(name);
    const before = snapshot(b);
    storage.calls = [];
    evolution.calls = [];
    for (const [method, path] of OPERATIONS) {
      const response = await call(method, path, a).set('x-account-name', b.name);
      expect(response.status).toBe(409);
      expect(response.body).toEqual({ error: { code: 'ACCOUNT_CHANGED' } });
    }
    expect(snapshot(b)).toEqual(before);
    expect(evolution.calls).toEqual([]);
    expect((await call('get', '/api/whatsapp/session', b)).body).toEqual({ state: 'connected' });
  });

  it('US2.3: a gestão de contas não traz informação alguma sobre conexões', async () => {
    const { admin, a } = await everyone();
    const name = await connected(a);
    await notify(name);
    storage.calls = [];
    evolution.calls = [];
    const response = await request(app.getHttpServer())
      .get('/api/accounts')
      .set('cookie', admin.cookie);
    expect(response.status).toBe(200);
    expect(response.text).not.toMatch(/wa-[0-9a-f]{32}|operator|connect|link|notice/i);
    for (const account of response.body.accounts) {
      expect(Object.keys(account)).toEqual(['name', 'role', 'status', 'createdAt']);
    }
    expect(storage.calls).toEqual([]);
    expect(evolution.calls).toEqual([]);
  });

  it('a saúde pública é a mesma com nenhuma, uma e várias conexões (FR-014)', async () => {
    const health = async () => {
      storage.calls = [];
      const response = await request(app.getHttpServer()).get('/api/health');
      expect(storage.calls).toEqual([]);
      return [response.status, response.body];
    };
    const admin = await member({ name: ADMIN });
    storage.connections.list = [];
    const none = await health();
    storage.connections.administratorCreated(admin.id);
    const one = await health();
    const a = await member({ name: A, role: 'common' });
    await connected(a);
    const several = await health();
    expect(storage.connections.list.length).toBeGreaterThan(1);
    expect(one).toEqual(none);
    expect(several).toEqual(none);
  });
});
