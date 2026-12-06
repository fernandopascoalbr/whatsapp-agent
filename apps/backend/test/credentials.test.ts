// Credenciais do agente (T022; FR-001, FR-002, SC-002, US1.1 a US1.3). Somente dados sintéticos.
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AGENT_NOTICE_VERSION } from '../src/storage/index.js';
import { AgentApp, CONFIG_BODY, KEY, OTHER_KEY, TOKEN } from './agent-app.js';

const t = new AgentApp();
afterAll(() => t.stop());

describe('credenciais do agente', () => {
  let cookie: string;
  const put = (provider: string, token: unknown = TOKEN) =>
    t.call('put', `/api/agent/credentials/${provider}`, cookie).send({ token });
  const list = () => t.call('get', '/api/agent/credentials', cookie);
  const everything = (response: { text: string; headers: unknown }) =>
    response.text + JSON.stringify(response.headers);

  beforeEach(async () => {
    await t.start();
    cookie = await t.signIn();
  });
  afterEach(() => t.close());

  it('valida no provedor, grava cifrado e só devolve a máscara', async () => {
    const saved = await put('anthropic');
    expect(saved.status).toBe(204);
    expect(t.server.seen).toHaveLength(1);
    const response = await list();
    expect(response.body).toEqual({
      available: true,
      items: [{ provider: 'anthropic', mask: '••••0001', state: 'ok' }],
    });
    expect(everything(response)).not.toContain(TOKEN);
    const rows = [...(t.storage.agent.fake.credentialRows.get('id-sentinela.ana')?.values() ?? [])];
    expect(rows).toHaveLength(1);
    expect(rows[0]?.secret.toString('latin1')).not.toContain(TOKEN);
  });

  it('token recusado pelo provedor: 422 e nada é gravado, sem o token na resposta', async () => {
    t.server.status = 401;
    const response = await put('anthropic');
    expect(response.status).toBe(422);
    expect(response.body).toEqual({ error: { code: 'AI_TOKEN_REJECTED' } });
    expect(everything(response)).not.toContain(TOKEN);
    expect((await list()).body.items).toEqual([]);
  });

  it.each([429, 500, 503])('provedor inalcançável ou em cota (%i): 502 e nada é gravado', async (status) => {
    t.server.status = status;
    const response = await put('openai');
    expect(response.status).toBe(502);
    expect(response.body).toEqual({ error: { code: 'AI_PROVIDER_UNAVAILABLE' } });
    expect((await list()).body.items).toEqual([]);
  });

  it('sem a chave de cifra: 503 AI_KEY_MISSING, o provedor nem é consultado, available false', async () => {
    await t.close();
    await t.start({});
    cookie = await t.signIn();
    const response = await put('anthropic');
    expect(response.status).toBe(503);
    expect(response.body).toEqual({ error: { code: 'AI_KEY_MISSING' } });
    expect(t.server.seen).toHaveLength(0);
    expect((await list()).body).toEqual({ available: false, items: [] });
  });

  it('provedor inválido é 404; token fora de 8 a 512 caracteres ou não texto é 400', async () => {
    expect((await put('gemini')).status).toBe(404);
    expect((await put('anthropic', 'curto')).status).toBe(400);
    expect((await put('anthropic', 'x'.repeat(513))).status).toBe(400);
    expect((await put('anthropic', 12345678)).status).toBe(400);
    expect(t.server.seen).toHaveLength(0);
  });

  it('substituir troca o anterior; remover apaga; os dois provedores são independentes', async () => {
    await put('anthropic');
    await put('openai', 'SENTINELA-token-openai-9999');
    await put('anthropic', 'SENTINELA-token-anthropic-7777');
    const items = (await list()).body.items as { provider: string; mask: string }[];
    expect(items.map((i) => `${i.provider}:${i.mask}`)).toEqual(['anthropic:••••7777', 'openai:••••9999']);
    expect((await t.call('delete', '/api/agent/credentials/anthropic', cookie)).status).toBe(204);
    expect((await t.call('delete', '/api/agent/credentials/anthropic', cookie)).status).toBe(204);
    expect(((await list()).body.items as { provider: string }[]).map((i) => i.provider)).toEqual(['openai']);
    expect((await t.call('delete', '/api/agent/credentials/gemini', cookie)).status).toBe(404);
  });

  it('remover o token do provedor ativo desliga o agente e torna os rascunhos obsoletos', async () => {
    await put('anthropic');
    await put('openai', 'SENTINELA-token-openai-9999');
    await t.inboxAccept(cookie);
    await t.call('post', '/api/agent/accept', cookie).send({ version: AGENT_NOTICE_VERSION });
    expect((await t.call('put', '/api/agent', cookie).send({ ...CONFIG_BODY, enabled: true })).status).toBe(204);
    // Remover o do outro provedor não mexe no agente.
    await t.call('delete', '/api/agent/credentials/openai', cookie);
    expect((await t.call('get', '/api/agent', cookie)).body.enabled).toBe(true);
    await t.call('delete', '/api/agent/credentials/anthropic', cookie);
    expect((await t.call('get', '/api/agent', cookie)).body.enabled).toBe(false);
    expect(t.storage.agent.fake.obsoleted).toContainEqual({ accountId: 'id-sentinela.ana', reason: 'no_token' });
  });

  it('chave trocada: o token fica ilegível e o agente é pausado (token_unreadable)', async () => {
    await put('anthropic');
    await t.inboxAccept(cookie);
    await t.call('post', '/api/agent/accept', cookie).send({ version: AGENT_NOTICE_VERSION });
    await t.call('put', '/api/agent', cookie).send({ ...CONFIG_BODY, enabled: true });
    const stored = [...(t.storage.agent.fake.credentialRows.get('id-sentinela.ana')?.values() ?? [])];
    await t.close();
    await t.start({ AI_TOKEN_KEY: OTHER_KEY });
    cookie = await t.signIn();
    // O armazenamento é novo: reaproveita o estado da execução anterior.
    t.storage.agent.fake.credentialRows.set('id-sentinela.ana', new Map(stored.map((c) => [c.provider, c])));
    t.storage.agent.fake.configs.set('id-sentinela.ana', {
      connectionId: 'c', enabled: true, pausedReason: null, provider: 'anthropic', model: null, mode: 'approval',
      prompt: null, timezone: 'UTC', windows: [], acceptedVersion: AGENT_NOTICE_VERSION, acceptedAt: null,
      activeFrom: null, ruleVersion: 0, updatedAt: new Date(),
    });
    const response = await list();
    expect(response.body.items).toEqual([{ provider: 'anthropic', mask: '••••0001', state: 'unreadable' }]);
    expect((await t.call('get', '/api/agent', cookie)).body.pausedReason).toBe('token_unreadable');
    // Retomar sem informar o token de novo não é possível.
    expect((await t.call('post', '/api/agent/resume', cookie)).status).toBe(409);
    expect(KEY).not.toBe(OTHER_KEY);
  });
});
