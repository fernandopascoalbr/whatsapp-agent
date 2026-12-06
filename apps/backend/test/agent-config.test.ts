// Configuração, aceite e retomada do agente (T024; FR-004, FR-014, FR-021). Somente dados sintéticos.
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AGENT_NOTICE_VERSION } from '../src/storage/index.js';
import { AgentApp, CONFIG_BODY, TOKEN, WINDOWS } from './agent-app.js';

const t = new AgentApp();
afterAll(() => t.stop());

describe('configuração do agente', () => {
  let cookie: string;
  const get = () => t.call('get', '/api/agent', cookie);
  const put = (body: object) => t.call('put', '/api/agent', cookie).send(body);
  const accept = (version: unknown = AGENT_NOTICE_VERSION) =>
    t.call('post', '/api/agent/accept', cookie).send({ version });
  const token = (provider = 'anthropic') =>
    t.call('put', `/api/agent/credentials/${provider}`, cookie).send({ token: TOKEN });
  const ready = async () => {
    await token();
    await t.inboxAccept(cookie);
    await accept();
  };
  const config = () => t.storage.agent.fake.configs.get('id-sentinela.ana');

  beforeEach(async () => {
    await t.start();
    cookie = await t.signIn();
  });
  afterEach(() => t.close());

  it('nasce desligado, modo aprovação, com os padrões e os modelos padrão', async () => {
    const response = await get();
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      noticeVersion: AGENT_NOTICE_VERSION,
      accepted: false,
      enabled: false,
      pausedReason: null,
      provider: null,
      mode: 'approval',
      prompt: null,
      usingDefaultPrompt: true,
      timezone: 'UTC',
      windows: WINDOWS,
      defaults: { model: { anthropic: expect.any(String), openai: expect.any(String) } },
      pendingCount: 0,
    });
  });

  it('ligar exige token do provedor, aceite vigente e coleta vigente (409 AGENT_NOT_READY)', async () => {
    const on = { ...CONFIG_BODY, enabled: true };
    const refused = async () => {
      const response = await put(on);
      expect(response.status).toBe(409);
      expect(response.body).toEqual({ error: { code: 'AGENT_NOT_READY' } });
      expect(config()?.enabled ?? false).toBe(false);
    };
    await refused();
    await token();
    await refused();
    await accept();
    await refused();
    await t.inboxAccept(cookie);
    expect((await put({ ...on, provider: 'openai' })).status).toBe(409);
    expect((await put(on)).status).toBe(204);
    expect((await get()).body).toMatchObject({ enabled: true, accepted: true, provider: 'anthropic' });
  });

  it('desligado, a configuração é gravada mesmo sem token e sem aceite', async () => {
    expect((await put({ ...CONFIG_BODY, mode: 'automatic', prompt: 'Seja breve.', model: 'modelo-x' })).status).toBe(204);
    expect((await get()).body).toMatchObject({
      enabled: false, mode: 'automatic', prompt: 'Seja breve.', usingDefaultPrompt: false, model: 'modelo-x',
      timezone: 'America/Sao_Paulo',
    });
    await put({ ...CONFIG_BODY, prompt: '' });
    expect((await get()).body).toMatchObject({ prompt: null, usingDefaultPrompt: true });
  });

  it.each([
    ['prompt com 4.001 caracteres', { prompt: 'a'.repeat(4001) }],
    ['prompt não texto', { prompt: 5 }],
    ['fuso desconhecido', { timezone: 'Marte/Olimpo' }],
    ['modo inválido', { mode: 'manual' }],
    ['provedor inválido', { provider: 'gemini' }],
    ['enabled não booleano', { enabled: 'sim' }],
    ['modelo vazio', { model: '  ' }],
    ['faixa com fim menor que o início', { windows: WINDOWS.map((d, i) => (i === 0 ? [{ start: 600, end: 300 }] : d)) }],
    ['faixa com fim igual ao início', { windows: WINDOWS.map((d, i) => (i === 0 ? [{ start: 60, end: 60 }] : d)) }],
    ['faixas sobrepostas', { windows: WINDOWS.map((d, i) => (i === 0 ? [{ start: 0, end: 600 }, { start: 500, end: 700 }] : d)) }],
    ['quatro faixas no dia', { windows: WINDOWS.map((d, i) => (i === 0 ? [0, 1, 2, 3].map((n) => ({ start: n * 100, end: n * 100 + 50 })) : d)) }],
    ['seis dias', { windows: WINDOWS.slice(0, 6) }],
  ])('400 BAD_REQUEST: %s', async (_name, change) => {
    const response = await put({ ...CONFIG_BODY, ...change });
    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: { code: 'BAD_REQUEST' } });
    expect(config()).toBeUndefined();
  });

  it('prompt de 4.000 caracteres e três faixas por dia, sem sobreposição, são aceitos', async () => {
    const day = [{ start: 0, end: 100 }, { start: 100, end: 200 }, { start: 300, end: 400 }];
    expect((await put({ ...CONFIG_BODY, prompt: 'a'.repeat(4000), windows: WINDOWS.map(() => day) })).status).toBe(204);
  });

  it('aceite: só a versão vigente; outra versão é 409 e nada muda; versão não inteira é 400', async () => {
    expect((await accept(AGENT_NOTICE_VERSION + 1)).status).toBe(409);
    expect((await accept(AGENT_NOTICE_VERSION - 1)).body).toEqual({ error: { code: 'ACCEPT_VERSION_OUTDATED' } });
    expect((await accept('1')).status).toBe(400);
    expect((await get()).body.accepted).toBe(false);
    expect((await accept()).status).toBe(204);
    expect((await get()).body.accepted).toBe(true);
  });

  it('subir a versão do aviso perde o aceite', async () => {
    await accept();
    config()!.acceptedVersion = AGENT_NOTICE_VERSION - 1;
    expect((await get()).body.accepted).toBe(false);
  });

  it('toda mudança incrementa a versão de regra; desligar torna os rascunhos obsoletos', async () => {
    await ready();
    await put({ ...CONFIG_BODY, enabled: true });
    const before = config()!.ruleVersion;
    await put({ ...CONFIG_BODY, enabled: true, mode: 'automatic' });
    expect(config()!.ruleVersion).toBe(before + 1);
    await put({ ...CONFIG_BODY, enabled: false });
    expect(config()!.ruleVersion).toBe(before + 2);
    expect(t.storage.agent.fake.obsoleted).toContainEqual({ accountId: 'id-sentinela.ana', reason: 'off' });
  });

  it('marco de ativação: ligar, religar, trocar de provedor e retomar após pausa', async () => {
    await ready();
    await token('openai');
    expect(config()!.activeFrom).toBeNull();
    const stamps: (Date | null)[] = [];
    const wait = () => new Promise((resolve) => setTimeout(resolve, 5));
    await put({ ...CONFIG_BODY, enabled: true });
    stamps.push(config()!.activeFrom);
    await wait();
    await put({ ...CONFIG_BODY, enabled: false });
    expect(config()!.activeFrom).toEqual(stamps[0]);
    await wait();
    await put({ ...CONFIG_BODY, enabled: true });
    stamps.push(config()!.activeFrom);
    await wait();
    await put({ ...CONFIG_BODY, enabled: true, provider: 'openai' });
    stamps.push(config()!.activeFrom);
    await wait();
    config()!.pausedReason = 'auth';
    expect((await t.call('post', '/api/agent/resume', cookie)).status).toBe(204);
    stamps.push(config()!.activeFrom);
    expect(stamps.every((s) => s !== null)).toBe(true);
    const times = stamps.map((s) => s!.getTime());
    expect(new Set(times).size).toBe(4);
    expect([...times].sort((a, b) => a - b)).toEqual(times);
  });

  it('salvar sem mudar a ligação não move o marco de ativação', async () => {
    await ready();
    await put({ ...CONFIG_BODY, enabled: true });
    const stamp = config()!.activeFrom;
    await put({ ...CONFIG_BODY, enabled: true, prompt: 'Novo.' });
    expect(config()!.activeFrom).toEqual(stamp);
  });

  it('retomar: só com pausa e token do provedor válido; senão 409 AGENT_NOT_READY', async () => {
    await ready();
    await put({ ...CONFIG_BODY, enabled: true });
    expect((await t.call('post', '/api/agent/resume', cookie)).status).toBe(409);
    config()!.pausedReason = 'auth';
    expect((await get()).body.pausedReason).toBe('auth');
    t.storage.agent.fake.credentialRows.get('id-sentinela.ana')?.clear();
    const response = await t.call('post', '/api/agent/resume', cookie);
    expect(response.status).toBe(409);
    expect(response.body).toEqual({ error: { code: 'AGENT_NOT_READY' } });
    await token();
    expect((await t.call('post', '/api/agent/resume', cookie)).status).toBe(204);
    expect((await get()).body.pausedReason).toBeNull();
  });
});
