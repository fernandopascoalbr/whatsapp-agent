// Configuração, aceite, retomada e marco de ativação no PostgreSQL real (T024; FR-004, FR-014, FR-021).
import { describe, expect, it } from 'vitest';
import { tokenHash } from '../src/features/accounts/index.js';
import { AGENT_NOTICE_VERSION, type ConfigInput } from '../src/storage/index.js';
import { ALL_DAY, later, NOW, useAgent } from './agent-harness.js';

const INPUT: ConfigInput = {
  enabled: true,
  provider: 'anthropic',
  model: null,
  mode: 'approval',
  prompt: null,
  timezone: 'UTC',
  windows: JSON.parse(ALL_DAY),
};
const NEW_PROMPT = 'Prompt novo, só da próxima resposta.';

describe('configuração do agente', () => {
  const t = useAgent('agent-config');

  /** Agente já ligado numa conversa com uma execução `waiting` cujo gatilho é anterior a `NOW`. */
  async function ready() {
    const storage = await t.prepared();
    const s = await t.scenario(storage, { mode: 'approval' });
    const config = storage.agent.config;
    const save = (changes: Partial<ConfigInput> = {}, now = NOW, access = s.access) =>
      config.save(s.accountId, { ...INPUT, ...changes }, access, now);
    const row = async () => (await t.rows('SELECT * FROM agent'))[0];
    const off = () => t.admin().query('UPDATE agent SET enabled = false, active_from = NULL');
    return { storage, s, config, save, row, off };
  }

  it('sem linha: configuração ausente e sem aceite; aceitar grava a versão e é idempotente', async () => {
    const storage = await t.prepared();
    const session = await t.linked(storage);
    const { config } = storage.agent;
    expect(await config.settings(session.owner.id)).toMatchObject({ config: null, collecting: true, tokens: [] });
    expect(await config.accept(session.owner.id, session.access, NOW)).toBe(true);
    const first = (await t.rows('SELECT accepted_version, accepted_at, enabled, mode FROM agent'))[0];
    expect(first).toMatchObject({ accepted_version: AGENT_NOTICE_VERSION, enabled: false, mode: 'approval' });
    expect(await config.accept(session.owner.id, session.access, later(60_000))).toBe(true);
    expect((await t.rows('SELECT accepted_at FROM agent'))[0]?.accepted_at).toEqual(first?.accepted_at);
    expect(await config.accept(session.owner.id, tokenHash('acesso-inexistente'), NOW)).toBe(false);
  });

  it('ligar exige token, aceite e coleta: senão not_ready e nada muda', async () => {
    const storage = await t.prepared();
    const session = await t.linked(storage);
    const { config } = storage.agent;
    const save = () => config.save(session.owner.id, INPUT, session.access, NOW);
    expect(await save()).toBe('not_ready');
    expect(await t.count('agent')).toBe(0);
    await config.accept(session.owner.id, session.access, NOW);
    expect(await save()).toBe('not_ready');
    await storage.agent.credentials.save(session.owner.id, 'anthropic', Buffer.from('x'), '••••0000', session.access, NOW);
    expect(await save()).toBe('saved');
    expect((await t.rows('SELECT enabled, provider, active_from FROM agent'))[0]).toMatchObject({
      enabled: true, provider: 'anthropic', active_from: NOW,
    });
    // Coleta da 005 perdida: ligar de novo não é possível; desligar sim.
    await t.admin().query('UPDATE connection SET accepted_version = NULL');
    expect(await config.save(session.owner.id, INPUT, session.access, NOW)).toBe('not_ready');
    expect(await config.save(session.owner.id, { ...INPUT, enabled: false }, session.access, NOW)).toBe('saved');
  });

  it('acesso inválido: denied e nada muda', async () => {
    const { save, row } = await ready();
    const before = await row();
    expect(await save({}, NOW, tokenHash('acesso-inexistente'))).toBe('denied');
    expect(await row()).toEqual(before);
  });

  it('toda mudança incrementa a versão de regra; prompt novo vale só da próxima resposta', async () => {
    const { storage, s, save, row } = await ready();
    expect(await save({ prompt: NEW_PROMPT, mode: 'automatic' })).toBe('saved');
    expect(Number((await row()).rule_version)).toBe(1);
    expect(await save({ prompt: NEW_PROMPT })).toBe('saved');
    expect(Number((await row()).rule_version)).toBe(2);
    // A chamada já iniciada guarda a versão antiga: a resposta dela é descartada (regra mudou) ...
    const begin = await storage.agent.gate.beginCall(s.runId, NOW);
    expect(begin).toMatchObject({ outcome: 'call', prompt: NEW_PROMPT });
    await save({ prompt: 'Outro prompt.' });
    expect(await storage.agent.gate.finishCall(s.runId, { ok: true, text: 'texto' }, NOW)).toMatchObject({
      outcome: 'cancelled', reason: 'rule_changed',
    });
  });

  /** Rascunho pendente e token do outro provedor, para as mudanças que o tornam obsoleto. */
  async function drafted() {
    const r = await ready();
    await t.admin().query(
      `INSERT INTO ai_credential (account_id, provider, secret, mask, created_at) VALUES ($1, 'openai', '\\x00', '••••0000', $2)`,
      [r.s.accountId, NOW],
    );
    await r.storage.agent.gate.beginCall(r.s.runId, NOW);
    await r.storage.agent.gate.finishCall(r.s.runId, { ok: true, text: 'rascunho sintetico' }, NOW);
    expect((await r.s.state()).state).toBe('draft');
    return r;
  }

  it('desligar torna os rascunhos obsoletos (off)', async () => {
    const { s, save } = await drafted();
    expect(await save({ enabled: false })).toBe('saved');
    expect(await s.state()).toMatchObject({ state: 'obsolete', reason: 'off' });
  });

  it('trocar de provedor torna os rascunhos obsoletos (rule_changed)', async () => {
    const { s, save } = await drafted();
    expect(await save({ provider: 'openai' })).toBe('saved');
    expect(await s.state()).toMatchObject({ state: 'obsolete', reason: 'rule_changed' });
  });

  /** Mensagem anterior à transição nunca é respondida: o gatilho (NOW - 60 s) é mais velho que o marco. */
  const blocked = async (storage: Awaited<ReturnType<typeof ready>>['storage'], runId: string) =>
    expect(await storage.agent.gate.beginCall(runId, later(1_000))).toEqual({ outcome: 'ignored', reason: 'before_activation' });

  it('marco: ligar pela primeira vez', async () => {
    const { storage, s, save, off } = await ready();
    await off();
    expect(await save({}, NOW)).toBe('saved');
    await blocked(storage, s.runId);
  });

  it('marco: religar depois de desligar', async () => {
    const { storage, s, save } = await ready();
    expect(await save({ enabled: false }, later(-2_000))).toBe('saved');
    expect(await save({}, NOW)).toBe('saved');
    await blocked(storage, s.runId);
  });

  it('marco: retomar depois de pausa', async () => {
    const { storage, s, config, row } = await ready();
    await t.admin().query("UPDATE agent SET paused_reason = 'auth'");
    expect(await config.resume(s.accountId, s.access, NOW)).toBe('saved');
    expect((await row()).paused_reason).toBeNull();
    expect(Number((await row()).rule_version)).toBe(1);
    await blocked(storage, s.runId);
  });

  it('marco: trocar de provedor', async () => {
    const { storage, s, save } = await ready();
    await t.admin().query(
      `INSERT INTO ai_credential (account_id, provider, secret, mask, created_at) VALUES ($1, 'openai', '\\x00', '••••0000', $2)`,
      [s.accountId, NOW],
    );
    expect(await save({ provider: 'openai' }, NOW)).toBe('saved');
    await blocked(storage, s.runId);
  });

  it('salvar sem mudar a ligação não move o marco', async () => {
    const { save, row } = await ready();
    const stamp = (await row()).active_from;
    expect(await save({ prompt: 'Novo.' }, NOW)).toBe('saved');
    expect((await row()).active_from).toEqual(stamp);
  });

  it('retomar: sem pausa ou sem token do provedor, not_ready; acesso inválido, denied', async () => {
    const { s, config, row } = await ready();
    expect(await config.resume(s.accountId, s.access, NOW)).toBe('not_ready');
    await t.admin().query("UPDATE agent SET paused_reason = 'auth'");
    expect(await config.resume(s.accountId, tokenHash('acesso-inexistente'), NOW)).toBe('denied');
    await t.admin().query('DELETE FROM ai_credential');
    expect(await config.resume(s.accountId, s.access, NOW)).toBe('not_ready');
    expect((await row()).paused_reason).toBe('auth');
  });
});
