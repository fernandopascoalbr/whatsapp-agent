// Checagem 3 (despacho), no PostgreSQL real. "Envio contado" é a decisão `dispatch` de beginDispatch,
// o único caminho para `dispatching`. Somente dados sintéticos.
import { describe, expect, it } from 'vitest';
import { CountingProvider, HOUR, NOW, Pauses, useAgent } from './agent-harness.js';

describe('checagem 3: beginDispatch', () => {
  const t = useAgent('agent-gate-dispatch');

  /** Execução automática com a chamada e a resposta já feitas (estado `calling`, texto guardado). */
  async function answered(mode: 'approval' | 'automatic', hooks?: Pauses) {
    const storage = await t.prepared(hooks);
    const s = await t.scenario(storage, { mode });
    const provider = new CountingProvider();
    await storage.agent.gate.beginCall(s.runId, NOW);
    provider.call();
    const finish = await storage.agent.gate.finishCall(s.runId, { ok: true, text: provider.text }, NOW);
    return { storage, s, text: provider.text, finish };
  }

  it('automático: mudança entre finishCall e beginDispatch: 0 envios', async () => {
    const { storage, s } = await answered('automatic');
    await s.mutate(t.changes(s).manual as never);
    expect(await storage.agent.gate.beginDispatch(s.runId, NOW)).toEqual({ outcome: 'cancelled', reason: 'manual' });
    expect(await s.state()).toMatchObject({ state: 'cancelled', reason: 'manual' });
  });

  it('automático: mudança que só incrementa a versão (outro contato) também cancela', async () => {
    const { storage, s } = await answered('automatic');
    await s.mutate(async () => {});
    expect(await storage.agent.gate.beginDispatch(s.runId, NOW)).toEqual({
      outcome: 'cancelled',
      reason: 'rule_changed',
    });
  });

  it('automático: mudança depois do COMMIT de beginDispatch: exatamente 1 envio, e a segunda decisão é recusada', async () => {
    const { storage, s, text } = await answered('automatic');
    const first = await storage.agent.gate.beginDispatch(s.runId, NOW);
    expect(first).toMatchObject({ outcome: 'dispatch', text, origin: 'agent', accountId: s.accountId });
    await s.mutate(t.changes(s).manual as never);
    expect(await s.state()).toMatchObject({ state: 'dispatching', draft_text: text });
    expect(await storage.agent.gate.beginDispatch(s.runId, NOW)).toEqual({ outcome: 'refused' });
  });

  it('decisão pausada na trava: a mudança concorrente espera e o envio sai uma vez', async () => {
    const pauses = new Pauses();
    const { storage, s } = await answered('automatic', pauses);
    const gate = pauses.pause('agent:dispatch:locked');
    const dispatching = storage.agent.gate.beginDispatch(s.runId, NOW);
    await gate.reached;
    const marking = s.mutate(t.changes(s).manual as never);
    await t.blocked();
    gate.release();
    expect((await dispatching).outcome).toBe('dispatch');
    await marking;
    expect((await s.state()).state).toBe('dispatching');
  });

  it('aprovação duplicada em paralelo: 1 envio', async () => {
    const { storage, s } = await answered('approval');
    const results = await Promise.all(
      Array.from({ length: 6 }, () => storage.agent.gate.beginDispatch(s.runId, NOW)),
    );
    expect(results.filter((r) => r.outcome === 'dispatch')).toHaveLength(1);
    expect(results.filter((r) => r.outcome === 'refused')).toHaveLength(5);
    expect(await s.state()).toMatchObject({ state: 'dispatching', decision: 'approved' });
  });

  it('aprovação com edição: origem plataforma e decisão `approved_edited`', async () => {
    const { storage, s } = await answered('approval');
    expect(await storage.agent.gate.beginDispatch(s.runId, NOW, 'texto editado sintetico')).toMatchObject({
      outcome: 'dispatch',
      text: 'texto editado sintetico',
      origin: 'platform',
    });
    expect(await s.state()).toMatchObject({ decision: 'approved_edited', draft_text: 'texto editado sintetico' });
  });

  it('edição igual ao rascunho é aprovação simples; edição vazia ou grande demais é recusada', async () => {
    const { storage, s, text } = await answered('approval');
    expect(await storage.agent.gate.beginDispatch(s.runId, NOW, '')).toEqual({ outcome: 'refused' });
    expect(await storage.agent.gate.beginDispatch(s.runId, NOW, 'x'.repeat(4097))).toEqual({ outcome: 'refused' });
    expect((await s.state()).state).toBe('draft');
    expect(await storage.agent.gate.beginDispatch(s.runId, NOW, text)).toMatchObject({ origin: 'agent' });
    expect((await s.state()).decision).toBe('approved');
  });

  it('rascunho expirado: recusa e estado `expired`', async () => {
    const { storage, s } = await answered('approval');
    const late = new Date(NOW.getTime() + 24 * HOUR);
    expect(await storage.agent.gate.beginDispatch(s.runId, late)).toEqual({ outcome: 'expired' });
    expect((await s.state()).state).toBe('expired');
  });

  it('rascunho rejeitado, já encerrado ou inexistente: recusa', async () => {
    const { storage, s } = await answered('approval');
    await t.admin().query("UPDATE agent_run SET state = 'rejected', decision = 'rejected' WHERE id = $1", [s.runId]);
    expect(await storage.agent.gate.beginDispatch(s.runId, NOW)).toEqual({ outcome: 'refused' });
    expect(await storage.agent.gate.beginDispatch('00000000-0000-4000-8000-000000000000', NOW)).toEqual({
      outcome: 'absent',
    });
  });

  it.each([
    ['owner_replied', 'obsolete'],
    ['off', 'obsolete'],
    ['paused', 'obsolete'],
    ['no_accept', 'obsolete'],
    ['no_token', 'obsolete'],
    ['manual', 'cancelled'],
    ['sealed', 'cancelled'],
    ['account_disabled', 'cancelled'],
  ])('rascunho com %s: aprovação recusada (%s), 0 envios', async (reason, state) => {
    const { storage, s } = await answered('approval');
    await s.mutate(t.changes(s)[reason] as never);
    const result = await storage.agent.gate.beginDispatch(s.runId, NOW);
    expect(result.outcome).toBe(state);
    expect(await s.state()).toMatchObject({ state, reason });
    expect(await t.rows("SELECT 1 FROM agent_run WHERE state = 'dispatching'")).toHaveLength(0);
  });

  it('rascunho sobrevive a mudança de regra sem efeito sobre ele (R8)', async () => {
    const { storage, s } = await answered('approval');
    await s.mutate(async () => {});
    expect((await storage.agent.gate.beginDispatch(s.runId, NOW)).outcome).toBe('dispatch');
  });

  it('a mensagem do próprio envio (chave = execução) não conta como resposta da dona', async () => {
    const { storage, s } = await answered('automatic');
    await s.message(s.conversationId, { origin: 'agent', at: new Date(NOW.getTime() - 1000), sendKey: s.runId });
    expect((await storage.agent.gate.beginDispatch(s.runId, NOW)).outcome).toBe('dispatch');
  });
});
