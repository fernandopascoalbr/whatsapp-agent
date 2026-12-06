// SC-008: tetos de 6 por conversa e 30 por conexão por hora sob concorrência real. Somente dados sintéticos.
import { describe, expect, it } from 'vitest';
import { HOUR, NOW, useAgent } from './agent-harness.js';

describe('tetos por hora sob concorrência (SC-008)', () => {
  const t = useAgent('agent-limits');

  it('200 gatilhos de 20 conversas e 2 conexões: no máximo 6 por conversa e 30 por conexão', async () => {
    const storage = await t.prepared();
    const a = await t.scenario(storage);
    const b = await t.scenario(storage, { linkName: `wa-${'b'.repeat(32)}`, owner: 'sentinela.segunda' });

    // Cada conexão tem 10 conversas de 10 gatilhos. O índice `agent_run_waiting` admite uma só
    // execução `waiting` por conversa, então cada onda reúne o gatilho de número `m` de todas as
    // conversas (20 concorrentes, 10 por conexão); as ondas seguem em sequência.
    const waves: string[][] = Array.from({ length: 10 }, () => []);
    for (const [index, s] of [a, b].entries()) {
      for (let c = 0; c < 10; c += 1) {
        const number = `55119999${index}${String(c).padStart(4, '0')}`;
        const conversation = c === 0 ? s.conversationId : await s.conversation({ number });
        for (let m = 0; m < 10; m += 1) {
          const first = c === 0 && m === 0;
          const trigger = first ? s.triggerId : await s.message(conversation);
          waves[m]?.push(first ? s.runId : await s.run(conversation, trigger, undefined, true));
        }
      }
    }
    expect(waves.flat()).toHaveLength(200);

    const results = [];
    for (const wave of waves) {
      for (const id of wave) await a.wake(id);
      results.push(...(await Promise.all(wave.map((id) => storage.agent.gate.beginCall(id, NOW)))));
    }
    const calls = results.filter((result) => result.outcome === 'call');
    const ignored = results.filter((result) => result.outcome === 'ignored');
    expect(calls.length + ignored.length).toBe(200);
    expect(ignored.every((result) => result.outcome === 'ignored' && result.reason === 'limit')).toBe(true);

    const perConnection = await t.rows(
      'SELECT connection_id, count(*)::int AS total FROM agent_run WHERE call_started_at IS NOT NULL GROUP BY connection_id',
    );
    expect(perConnection).toHaveLength(2);
    for (const row of perConnection) expect(row.total).toBe(30);
    const perConversation = await t.rows(
      'SELECT count(*)::int AS total FROM agent_run WHERE call_started_at IS NOT NULL GROUP BY conversation_id',
    );
    expect(Math.max(...perConversation.map((row) => row.total as number))).toBeLessThanOrEqual(6);
    expect(await t.rows("SELECT 1 FROM agent_run WHERE state = 'ignored' AND reason = 'limit'")).toHaveLength(140);
  });

  it('gatilhos ignorados por regra não contam; a hora vira com o relógio injetado', async () => {
    const storage = await t.prepared();
    const s = await t.scenario(storage);
    await s.mutate(t.changes(s).manual as never);
    // Dez gatilhos de contato manual: ignorados por regra, nenhum conta.
    expect(await storage.agent.gate.beginCall(s.runId, NOW)).toEqual({ outcome: 'ignored', reason: 'manual' });
    for (let i = 0; i < 9; i += 1) {
      const id = await s.run(s.conversationId, await s.message(s.conversationId));
      expect(await storage.agent.gate.beginCall(id, NOW)).toEqual({ outcome: 'ignored', reason: 'manual' });
    }
    expect(await t.rows('SELECT 1 FROM agent_run WHERE call_started_at IS NOT NULL')).toHaveLength(0);

    // Desmarcado, os seis primeiros passam; o sétimo cai no teto.
    await s.mutate((sql) => sql('DELETE FROM contact_mark WHERE connection_id = $1', [s.connectionId]).then(() => {}));
    const first = [];
    for (let i = 0; i < 7; i += 1) {
      const id = await s.run(s.conversationId, await s.message(s.conversationId));
      first.push(await storage.agent.gate.beginCall(id, NOW));
    }
    expect(first.filter((r) => r.outcome === 'call')).toHaveLength(6);
    expect(first.filter((r) => r.outcome === 'ignored')).toHaveLength(1);

    // Passada a hora (com o 1 ms de folga do corte inclusivo), a conversa volta a ter vagas.
    const next = new Date(NOW.getTime() + HOUR + 1);
    const second = [];
    for (let i = 0; i < 6; i += 1) {
      const id = await s.run(s.conversationId, await s.message(s.conversationId));
      second.push(await storage.agent.gate.beginCall(id, next));
    }
    expect(second.filter((r) => r.outcome === 'call')).toHaveLength(6);
  });
});
