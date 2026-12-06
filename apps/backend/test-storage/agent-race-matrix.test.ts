// Matriz condição de FR-005 x ponto de mudança, no PostgreSQL real (plan, mapeamento SC-001). Modo
// automático: a execução percorre as três checagens e a mudança acontece em um dos quatro pontos.
// "Envio contado" é a decisão `dispatch` de beginDispatch. Somente dados sintéticos.
import { describe, expect, it } from 'vitest';
import { CountingProvider, NOW, useAgent } from './agent-harness.js';

type Point = 'before-1' | 'between-1-2' | 'between-2-3' | 'after-3';
const POINTS: Point[] = ['before-1', 'between-1-2', 'between-2-3', 'after-3'];
const CONDITIONS = [
  'manual',
  'off',
  'paused',
  'no_accept',
  'no_token',
  'account_disabled',
  'not_linked',
  'sealed',
  'out_of_window',
  'before_activation',
  'owner_replied',
];

/** Resultado esperado de cada ponto: onde a mudança é vista e quantos envios e chamadas restam. */
const EXPECTED: Record<Point, { provider: number; sends: number; stage: string }> = {
  'before-1': { provider: 0, sends: 0, stage: 'ignored' },
  'between-1-2': { provider: 1, sends: 0, stage: 'cancelled-at-response' },
  'between-2-3': { provider: 1, sends: 0, stage: 'cancelled-at-dispatch' },
  'after-3': { provider: 1, sends: 1, stage: 'dispatched' },
};

describe('matriz condição x ponto de mudança', () => {
  const t = useAgent('agent-race-matrix');

  for (const condition of CONDITIONS) {
    describe(condition, () => {
      it.each(POINTS)('%s', async (point) => {
        const storage = await t.prepared();
        const s = await t.scenario(storage, { mode: 'automatic' });
        const change = () => s.mutate(t.changes(s)[condition] as never);
        const provider = new CountingProvider();
        const gate = storage.agent.gate;

        if (point === 'before-1') await change();
        const begin = await gate.beginCall(s.runId, NOW);
        let finish;
        let dispatch;
        if (begin.outcome === 'call') {
          provider.call();
          if (point === 'between-1-2') await change();
          finish = await gate.finishCall(s.runId, { ok: true, text: provider.text }, NOW);
          if (finish.outcome === 'proceed') {
            if (point === 'between-2-3') await change();
            dispatch = await gate.beginDispatch(s.runId, NOW);
            if (point === 'after-3') await change();
          }
        }

        const expected = EXPECTED[point];
        expect(provider.calls).toBe(expected.provider);
        const sends = dispatch?.outcome === 'dispatch' ? 1 : 0;
        expect(sends).toBe(expected.sends);
        const row = await s.state();
        switch (expected.stage) {
          case 'ignored':
            expect(begin).toEqual({ outcome: 'ignored', reason: condition });
            expect(row).toMatchObject({ state: 'ignored', reason: condition });
            break;
          case 'cancelled-at-response':
            expect(finish).toEqual({ outcome: 'cancelled', reason: condition });
            expect(row).toMatchObject({ state: 'cancelled', reason: condition, draft_text: null });
            break;
          case 'cancelled-at-dispatch':
            expect(dispatch).toEqual({ outcome: 'cancelled', reason: condition });
            expect(row).toMatchObject({ state: 'cancelled', reason: condition });
            break;
          default:
            // Depois do ponto sem volta a mudança não cancela nada: o envio já está decidido.
            expect(row.state).toBe('dispatching');
        }
      });
    });
  }
});
