// Redefinição de senha e tokens de IA (T023; FR-003, US1.5). Somente dados sintéticos.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ADMIN, PASSWORD, signIn } from './accounts.js';
import { AgentApp, CONFIG_BODY, KEY, TOKEN } from './agent-app.js';
import { FakeEvolution } from './fake-evolution.js';
import { AGENT_NOTICE_VERSION } from '../src/storage/index.js';
import { TEST_SECRETS } from './test-env.js';

const evolution = new FakeEvolution(TEST_SECRETS.EVOLUTION_API_KEY);
const t = new AgentApp();
const TARGET = 'sentinela.ana';
const ID = `id-${TARGET}`;
const RESET = 'SENTINELA-senha-redefinida';

describe('redefinição e tokens de IA', () => {
  let cookie: string;
  let admin: string;

  beforeAll(() => evolution.start());
  afterAll(async () => {
    await evolution.stop();
    await t.stop();
  });
  beforeEach(async () => {
    evolution.reset();
    await t.start({ AI_TOKEN_KEY: KEY, EVOLUTION_BASE_URL: evolution.url });
    admin = await t.signIn({ role: 'administrator' });
    cookie = await t.signIn({ name: TARGET, role: 'common' });
    // Conta com token, aceite, coleta e agente ligado.
    await t.call('put', '/api/agent/credentials/anthropic', cookie).send({ token: TOKEN });
    await t.inboxAccept(cookie);
    await t.call('post', '/api/agent/accept', cookie).send({ version: AGENT_NOTICE_VERSION });
    expect((await t.call('put', '/api/agent', cookie).send({ ...CONFIG_BODY, enabled: true })).status).toBe(204);
  });
  afterEach(() => t.close());

  const armed = () => ({
    tokens: t.storage.agent.fake.credentialRows.get(ID)?.size ?? 0,
    enabled: t.storage.agent.fake.configs.get(ID)?.enabled,
  });

  it('redefinição por outra pessoa remove os tokens e desliga o agente', async () => {
    expect(armed()).toEqual({ tokens: 1, enabled: true });
    const before = t.storage.agent.fake.configs.get(ID)!.ruleVersion;
    const response = await t.call('put', '/api/accounts/password', admin).send({ name: TARGET, password: RESET });
    expect(response.status).toBe(204);
    expect(armed()).toEqual({ tokens: 0, enabled: false });
    expect(t.storage.agent.fake.configs.get(ID)!.ruleVersion).toBeGreaterThan(before);
    expect(t.storage.agent.fake.obsoleted).toContainEqual({ accountId: ID, reason: 'off' });
    // A conta entra de novo e vê a lista vazia.
    const entered = await signIn(t.app, TARGET, RESET);
    expect(entered).toBeTruthy();
  });

  it('troca da própria senha não remove nada', async () => {
    const response = await t
      .call('put', '/api/session/password', cookie)
      .send({ currentPassword: PASSWORD, newPassword: 'SENTINELA-senha-nova' });
    expect(response.status).toBe(204);
    expect(armed()).toEqual({ tokens: 1, enabled: true });
  });

  it('recuperação pelo administrador (sem quem pede) não remove nada', async () => {
    const account = t.storage.accounts.accounts.find((a) => a.name === TARGET)!;
    await t.storage.accounts.replacePassword(account.id, 'hash', true, Buffer.alloc(32));
    expect(armed()).toEqual({ tokens: 1, enabled: true });
    expect(ADMIN).toBeTruthy();
  });

  it('redefinição recusada (acesso de quem pede inválido) não remove nada', async () => {
    const account = t.storage.accounts.accounts.find((a) => a.name === TARGET)!;
    const done = await t.storage.accounts.replacePassword(account.id, 'hash', true, Buffer.alloc(32), {
      token: Buffer.alloc(32, 1),
      now: new Date(),
      sealAt: new Date(),
    });
    expect(done).toBe(false);
    expect(armed()).toEqual({ tokens: 1, enabled: true });
  });
});
