// Fila do executor e envio do agente no PostgreSQL real (T014 e T015; FR-007, FR-009, FR-010, SC-003).
// Somente dados sintéticos.
import { describe, expect, it } from 'vitest';
import { HOUR, later, LINK, NOW, useAgent } from './agent-harness.js';

describe('fila do executor e envio', () => {
  const t = useAgent('agent-send');

  it('claimDue devolve só as vencidas e ignora (stale) as de gatilho com mais de 10 min', async () => {
    const storage = await t.prepared();
    const s = await t.scenario(storage);
    // O gatilho do cenário chegou 1 min antes de NOW; o prazo está no passado.
    expect(await storage.agent.claimDue(NOW, 10)).toEqual([s.runId]);
    expect((await s.state()).state).toBe('waiting');
    expect(await storage.agent.claimDue(later(-70_000 - 1), 10)).toEqual([]);
    expect(await storage.agent.claimDue(later(11 * 60_000), 10)).toEqual([]);
    expect(await s.state()).toMatchObject({ state: 'ignored', reason: 'stale' });
  });

  it('SKIP LOCKED: dois executores nunca reivindicam a mesma execução', async () => {
    const storage = await t.prepared();
    const s = await t.scenario(storage);
    const holder = await t.holder();
    await holder.client.query('SELECT id FROM agent_run WHERE id = $1 FOR UPDATE', [s.runId]);
    expect(await storage.agent.claimDue(NOW, 10)).toEqual([]);
    await holder.release();
    expect(await storage.agent.claimDue(NOW, 10)).toEqual([s.runId]);
  });

  it('calling com mais de 60 s vira failed (interrupted) e continua contando nos tetos', async () => {
    const storage = await t.prepared();
    const s = await t.scenario(storage);
    await storage.agent.gate.beginCall(s.runId, NOW);
    expect(await storage.agent.recoverInterrupted(later(59_000))).toBe(0);
    expect(await storage.agent.recoverInterrupted(later(60_000))).toBe(1);
    expect(await s.state()).toMatchObject({ state: 'failed', reason: 'interrupted' });
    const counted = await t.rows('SELECT count(*)::int AS n FROM agent_run WHERE call_started_at IS NOT NULL');
    expect(counted[0]?.n).toBe(1);
  });

  it('falhas do provedor por classe: registro com motivo; só auth pausa', async () => {
    const storage = await t.prepared();
    const reasons = ['auth', 'quota', 'timeout', 'unavailable', 'invalid_response'] as const;
    for (const [i, reason] of reasons.entries()) {
      const s = await t.scenario(storage, {
        owner: `dona${i}`,
        linkName: `wa-${String(i).repeat(32)}`,
      });
      await storage.agent.gate.beginCall(s.runId, NOW);
      expect(await storage.agent.gate.finishCall(s.runId, { ok: false, reason }, NOW)).toEqual({ outcome: 'failed', reason });
      expect(await s.state()).toMatchObject({ state: 'failed', reason });
      const agent = (await t.rows('SELECT paused_reason FROM agent WHERE connection_id = $1', [s.connectionId]))[0];
      expect(agent?.paused_reason).toBe(reason === 'auth' ? 'auth' : null);
    }
  });

  it('recusa por token trocado durante a chamada não pausa', async () => {
    const storage = await t.prepared();
    const s = await t.scenario(storage);
    await storage.agent.gate.beginCall(s.runId, NOW);
    await s.mutate(async () => {});
    await storage.agent.gate.finishCall(s.runId, { ok: false, reason: 'auth' }, NOW);
    expect((await t.rows('SELECT paused_reason FROM agent'))[0]?.paused_reason).toBeNull();
  });

  it('envio do agente: linha com origem agent e chave = execução; repetir devolve a mesma linha', async () => {
    const storage = await t.prepared();
    const s = await t.scenario(storage, { mode: 'automatic' });
    await storage.agent.gate.beginCall(s.runId, NOW);
    await storage.agent.gate.finishCall(s.runId, { ok: true, text: 'resposta sintetica' }, NOW);
    const start = await storage.agent.gate.beginDispatch(s.runId, NOW);
    if (start.outcome !== 'dispatch') throw new Error('esperado dispatch');
    const input = {
      accountId: s.accountId, conversationId: s.conversationId, linkName: LINK, key: s.runId,
      text: start.text, now: NOW, origin: start.origin, allow: () => true,
    };
    const first = await storage.inbox.beginSend(input);
    expect(first).toMatchObject({ outcome: 'started' });
    expect(await storage.inbox.beginSend(input)).toMatchObject({ outcome: 'existing' });
    if (first.outcome !== 'started') return;
    expect(await storage.inbox.finishSend({ id: first.id, linkName: LINK, externalId: 'ext-agente' })).toBe('sent');
    await storage.agent.settle(s.runId, 'sent', NOW);
    expect(await s.state()).toMatchObject({ state: 'sent' });
    const lines = await t.rows("SELECT origin, send_state, send_key FROM message WHERE send_key IS NOT NULL");
    expect(lines).toEqual([{ origin: 'agent', send_state: 'sent', send_key: s.runId }]);
  });

  it('settle só age em dispatching; falha de envio vira failed (send_failed)', async () => {
    const storage = await t.prepared();
    const s = await t.scenario(storage, { mode: 'automatic' });
    await storage.agent.settle(s.runId, 'sent', NOW);
    expect((await s.state()).state).toBe('waiting');
    await storage.agent.gate.beginCall(s.runId, NOW);
    await storage.agent.gate.finishCall(s.runId, { ok: true, text: 'x' }, NOW);
    await storage.agent.gate.beginDispatch(s.runId, NOW);
    await storage.agent.settle(s.runId, 'failed', NOW);
    expect(await s.state()).toMatchObject({ state: 'failed', reason: 'send_failed' });
  });

  it('aprovação de outra conta é absent e não muda nada', async () => {
    const storage = await t.prepared();
    const s = await t.scenario(storage, { mode: 'approval' });
    await storage.agent.gate.beginCall(s.runId, NOW);
    await storage.agent.gate.finishCall(s.runId, { ok: true, text: 'rascunho' }, NOW);
    expect(await storage.agent.gate.beginDispatch(s.runId, NOW, undefined, 'outra-conta-sintetica')).toEqual({ outcome: 'absent' });
    expect((await s.state()).state).toBe('draft');
    expect(HOUR).toBeGreaterThan(0);
  });
});
