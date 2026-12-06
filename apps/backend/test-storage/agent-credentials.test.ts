// Credenciais do agente no PostgreSQL real (T022; FR-001, FR-002, SC-002). Somente dados sintéticos.
import { describe, expect, it } from 'vitest';
import { createTokenCipher } from '../src/shared/token-cipher.js';
import { tokenHash } from '../src/features/accounts/index.js';
import { later, NOW, useAgent } from './agent-harness.js';

const cipher = createTokenCipher('ab'.repeat(32));
const TOKEN = 'SENTINELA-token-armazenado-0001';

describe('credenciais do agente', () => {
  const t = useAgent('agent-credentials');
  const setup = async () => {
    const storage = await t.prepared();
    const s = await t.scenario(storage, { mode: 'approval' });
    await t.admin().query('DELETE FROM ai_credential');
    const save = (provider: 'anthropic' | 'openai' = 'anthropic', token = TOKEN, access = s.access, now = NOW) =>
      storage.agent.credentials.save(
        s.accountId, provider, cipher.seal(token, s.accountId, provider), `••••${token.slice(-4)}`, access, now,
      );
    return { storage, s, save };
  };

  it('grava cifrado: o token em claro não está em coluna alguma de tabela alguma', async () => {
    const { s, save } = await setup();
    expect(await save()).toBe(true);
    const tables = (
      await t.rows("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'")
    ).map((row) => row.table_name as string);
    expect(tables).toContain('ai_credential');
    const hex = Buffer.from(TOKEN).toString('hex');
    for (const table of tables) {
      const dump = (await t.rows(`SELECT t::text AS row FROM ${table} t`)).map((r) => r.row).join('\n');
      expect(dump, table).not.toContain(TOKEN);
      expect(dump.toLowerCase(), table).not.toContain(hex);
    }
    const [row] = await t.rows('SELECT secret, mask FROM ai_credential');
    expect(row?.mask).toBe('••••0001');
    expect(cipher.open(row?.secret as Buffer, s.accountId, 'anthropic')).toBe(TOKEN);
  });

  it('substituir deixa uma só linha, a nova; os provedores são independentes', async () => {
    const { storage, s, save } = await setup();
    await save('anthropic', 'SENTINELA-token-antigo-1111');
    await save('openai', 'SENTINELA-token-openai-2222');
    await save('anthropic', 'SENTINELA-token-novo-3333');
    const items = await storage.agent.credentials.list(s.accountId);
    expect(items.map((i) => `${i.provider}:${i.mask}`)).toEqual(['anthropic:••••3333', 'openai:••••2222']);
    expect(await t.count('ai_credential')).toBe(2);
    expect(cipher.open((await storage.agent.credentials.find(s.accountId, 'anthropic')) as Buffer, s.accountId, 'anthropic')).toBe(
      'SENTINELA-token-novo-3333',
    );
  });

  it('acesso vencido ou desconhecido não grava nem remove', async () => {
    const { storage, s, save } = await setup();
    expect(await save('anthropic', TOKEN, tokenHash('acesso-inexistente'))).toBe(false);
    expect(await save('anthropic', TOKEN, s.access, later(9 * 3_600_000))).toBe(false);
    expect(await t.count('ai_credential')).toBe(0);
    await save();
    expect(await storage.agent.credentials.remove(s.accountId, 'anthropic', tokenHash('acesso-inexistente'), NOW)).toBe(false);
    expect(await t.count('ai_credential')).toBe(1);
  });

  it('remover o token do provedor ativo desliga o agente, torna rascunhos obsoletos e invalida regra', async () => {
    const { storage, s, save } = await setup();
    await save();
    await save('openai', 'SENTINELA-token-openai-2222');
    await storage.agent.gate.beginCall(s.runId, NOW);
    await storage.agent.gate.finishCall(s.runId, { ok: true, text: 'rascunho sintetico' }, NOW);
    expect((await s.state()).state).toBe('draft');
    const version = async () => Number((await t.rows('SELECT rule_version FROM agent'))[0]?.rule_version);
    const before = await version();
    // Outro provedor: nada muda no agente.
    expect(await storage.agent.credentials.remove(s.accountId, 'openai', s.access, NOW)).toBe(true);
    expect((await s.state()).state).toBe('draft');
    expect(await version()).toBe(before);
    expect(await storage.agent.credentials.remove(s.accountId, 'anthropic', s.access, NOW)).toBe(true);
    expect(await t.count('ai_credential')).toBe(0);
    expect((await t.rows('SELECT enabled FROM agent'))[0]?.enabled).toBe(false);
    expect(await s.state()).toMatchObject({ state: 'obsolete', reason: 'no_token' });
    expect(await version()).toBe(before + 1);
  });

  it('ilegível: pausa o agente do provedor uma só vez, invalida regra e torna rascunhos obsoletos', async () => {
    const { storage, s, save } = await setup();
    await save();
    await storage.agent.gate.beginCall(s.runId, NOW);
    await storage.agent.gate.finishCall(s.runId, { ok: true, text: 'rascunho sintetico' }, NOW);
    await storage.agent.credentials.markUnreadable(s.accountId, 'openai', NOW);
    expect((await t.rows('SELECT paused_reason FROM agent'))[0]?.paused_reason).toBeNull();
    await storage.agent.credentials.markUnreadable(s.accountId, 'anthropic', NOW);
    await storage.agent.credentials.markUnreadable(s.accountId, 'anthropic', NOW);
    expect((await t.rows('SELECT paused_reason, rule_version FROM agent'))[0]).toMatchObject({
      paused_reason: 'token_unreadable', rule_version: 1,
    });
    expect(await s.state()).toMatchObject({ state: 'obsolete', reason: 'paused' });
  });
});
