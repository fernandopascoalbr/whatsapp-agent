// Isolamento e erros seguros das rotas do agente (T025; FR-016, SC-002, SC-005, US1.4). Sintético.
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AGENT_NOTICE_VERSION } from '../src/storage/index.js';
import { NAME_HEADER } from './accounts.js';
import { AgentApp, CONFIG_BODY, TOKEN } from './agent-app.js';
import { captureOutput, type Capture } from './capture-output.js';

const t = new AgentApp();
afterAll(() => t.stop());

const PROMPT = 'SENTINELA-PROMPT-DA-ANA';
const OTHER_TOKEN = 'SENTINELA-token-da-bia-7777';

describe('isolamento do agente entre contas', () => {
  let ana: string;
  let bia: string;
  let admin: string;
  let capture: Capture;
  const seen: string[] = [];
  /** Só o que não é leitura da própria dona entra na varredura: erros e respostas a outras contas. */
  const record = <T extends { status: number; text: string; headers: unknown }>(response: T, own = false) => {
    if (!own || response.status >= 400) seen.push(response.text, JSON.stringify(response.headers));
    return response;
  };
  const as = (cookie: string, method: 'get' | 'post' | 'put' | 'delete', path: string, body?: object) =>
    t.call(method, path, cookie).send(body).then((response) => record(response, cookie === ana));

  beforeEach(async () => {
    seen.length = 0;
    await t.start();
    capture = captureOutput();
    admin = await t.signIn({ role: 'administrator' });
    ana = await t.signIn({ name: 'sentinela.ana', role: 'common' });
    bia = await t.signIn({ name: 'sentinela.bia', role: 'common' });
    await as(ana, 'put', '/api/agent/credentials/anthropic', { token: TOKEN });
    await as(ana, 'post', '/api/inbox/accept', { version: 1 });
    await as(ana, 'post', '/api/agent/accept', { version: AGENT_NOTICE_VERSION });
    await as(ana, 'put', '/api/agent', { ...CONFIG_BODY, enabled: true, prompt: PROMPT, mode: 'automatic' });
  });
  afterEach(async () => {
    const output = capture.text();
    capture.restore();
    await t.close();
    expect([...seen, output].join('\n')).not.toMatch(/SENTINELA-token|SENTINELA-PROMPT/);
  });

  it('a dona vê a própria configuração; outra conta e o administrador veem a delas', async () => {
    const own = await as(ana, 'get', '/api/agent');
    expect(own.body).toMatchObject({ enabled: true, prompt: PROMPT, mode: 'automatic', provider: 'anthropic' });
    for (const cookie of [bia, admin]) {
      expect((await as(cookie, 'get', '/api/agent')).body).toMatchObject({
        enabled: false, accepted: false, prompt: null, provider: null, mode: 'approval',
      });
      expect((await as(cookie, 'get', '/api/agent/credentials')).body.items).toEqual([]);
    }
    expect((await as(ana, 'get', '/api/agent/credentials')).body.items).toHaveLength(1);
  });

  it('mudanças de outra conta, do administrador inclusive, nunca alcançam a conta da Ana', async () => {
    for (const cookie of [bia, admin]) {
      await as(cookie, 'put', '/api/agent/credentials/anthropic', { token: OTHER_TOKEN });
      await as(cookie, 'put', '/api/agent', { ...CONFIG_BODY, prompt: 'outro' });
      await as(cookie, 'delete', '/api/agent/credentials/anthropic');
      expect((await as(cookie, 'post', '/api/agent/resume')).status).toBe(409);
    }
    expect((await as(ana, 'get', '/api/agent')).body).toMatchObject({ enabled: true, prompt: PROMPT });
    expect((await as(ana, 'get', '/api/agent/credentials')).body.items).toEqual([
      { provider: 'anthropic', mask: '••••0001', state: 'ok' },
    ]);
  });

  it('x-account-name trocado: 409 ACCOUNT_CHANGED e nada é lido nem alterado', async () => {
    const before = JSON.stringify([...t.storage.agent.fake.configs.entries()]);
    for (const [method, path, body] of [
      ['get', '/api/agent', undefined],
      ['put', '/api/agent', CONFIG_BODY],
      ['get', '/api/agent/credentials', undefined],
      ['delete', '/api/agent/credentials/anthropic', undefined],
    ] as const) {
      const response = record(await t.call(method, path, ana).set(NAME_HEADER, 'sentinela.bia').send(body));
      expect(response.status).toBe(409);
      expect(response.body).toEqual({ error: { code: 'ACCOUNT_CHANGED' } });
    }
    expect(JSON.stringify([...t.storage.agent.fake.configs.entries()])).toBe(before);
  });

  it('sem login e com conta desativada: 401, sem corpo além do código', async () => {
    const anonymous = record(await t.call('get', '/api/agent', ''));
    expect(anonymous.status).toBe(401);
    expect(anonymous.body).toEqual({ error: { code: 'UNAUTHORIZED' } });
    const account = t.storage.accounts.accounts.find((a) => a.name === 'sentinela.ana')!;
    await t.storage.accounts.setActive(account.id, false);
    expect((await as(ana, 'get', '/api/agent/credentials')).status).toBe(401);
  });

  it('erros não carregam token, prompt, texto, nome nem número; armazenamento fora é 503', async () => {
    t.server.status = 401;
    const rejected = await as(ana, 'put', '/api/agent/credentials/openai', { token: OTHER_TOKEN });
    expect(rejected.status).toBe(422);
    expect(rejected.text).not.toMatch(/SENTINELA/);
    expect((await as(ana, 'put', '/api/agent', { ...CONFIG_BODY, prompt: `${PROMPT}${'a'.repeat(4000)}` })).status).toBe(400);
    expect((await as(ana, 'put', '/api/agent/credentials/SENTINELA-provedor', { token: OTHER_TOKEN })).body).toEqual({
      error: { code: 'NOT_FOUND' },
    });
    t.storage.agent.fake.settings = async () => {
      throw new (await import('../src/storage/storage.js')).StorageUnavailableError();
    };
    const down = await as(ana, 'get', '/api/agent');
    expect(down.status).toBe(503);
    expect(down.body).toEqual({ error: { code: 'STORAGE_UNAVAILABLE' } });
    t.storage.agent.fake.settings = async () => {
      throw new Error(`falha com ${PROMPT} ${OTHER_TOKEN}`);
    };
    const crash = await as(ana, 'get', '/api/agent');
    expect(crash.status).toBe(500);
    expect(crash.body).toEqual({ error: { code: 'INTERNAL_ERROR' } });
  });
});
