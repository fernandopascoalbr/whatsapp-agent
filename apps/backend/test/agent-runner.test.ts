// Executor do agente com armazenamento e provedor simulados (FR-007, FR-009, SC-007, US3.4, US3.5).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AgentRunner, type AgentDispatcher } from '../src/features/agent/runner.service.js';
import { INTERRUPTED_MS, STALE_MS } from '../src/storage/index.js';
import { FakeAgentStore, FakeAiCaller } from './fake-agent.js';

const NOW = new Date('2026-01-01T12:00:00.000Z');
const ago = (ms: number) => new Date(NOW.getTime() - ms);

function setup(options: { intervalMs?: number } = {}) {
  const store = new FakeAgentStore();
  const caller = new FakeAiCaller();
  const delivered: string[] = [];
  const dispatcher: AgentDispatcher = {
    deliver: async (start) => {
      delivered.push(start.text);
      await store.settle(start.runId, 'sent');
      return 'sent';
    },
  };
  let clock = NOW;
  const runner = new AgentRunner(store, caller, dispatcher, { ...options, clock: () => clock });
  return { store, caller, delivered, runner, setClock: (d: Date) => (clock = d) };
}

describe('executor do agente', () => {
  afterEach(() => vi.useRealTimers());

  it('automático: beginCall, provedor, finishCall e envio, nesta ordem, uma vez', async () => {
    const { store, caller, delivered, runner } = setup();
    const run = store.add({ dueAt: ago(1000), triggerAt: ago(11_000) });
    await runner.tick();
    expect(store.calls).toEqual(['beginCall', 'finishCall', 'beginDispatch']);
    expect(caller.calls).toBe(1);
    expect(delivered).toEqual([caller.text]);
    expect(run.state).toBe('sent');
    await runner.tick();
    expect(caller.calls).toBe(1);
  });

  it('aprovação: grava o rascunho e não envia', async () => {
    const { store, caller, delivered, runner } = setup();
    const run = store.add({ dueAt: ago(1000), mode: 'approval' });
    await runner.tick();
    expect(run.state).toBe('draft');
    expect(delivered).toEqual([]);
    expect(caller.calls).toBe(1);
  });

  it('só reivindica as vencidas', async () => {
    const { store, caller, runner } = setup();
    const later = store.add({ dueAt: new Date(NOW.getTime() + 5000) });
    await runner.tick();
    expect(later.state).toBe('waiting');
    expect(caller.calls).toBe(0);
  });

  it('gatilho com mais de 10 min vira ignored (stale), sem chamada', async () => {
    const { store, caller, runner } = setup();
    const run = store.add({ dueAt: ago(1000), triggerAt: ago(STALE_MS + 1) });
    await runner.tick();
    expect(run).toMatchObject({ state: 'ignored', reason: 'stale' });
    expect(caller.calls).toBe(0);
    expect(store.calls).toEqual([]);
  });

  it('regra que proíbe: 0 chamadas ao provedor, 0 envios (SC-007)', async () => {
    const { store, caller, delivered, runner } = setup();
    store.blocked = 'manual';
    const run = store.add({ dueAt: ago(1000) });
    await runner.tick();
    expect(run).toMatchObject({ state: 'ignored', reason: 'manual' });
    expect(caller.calls).toBe(0);
    expect(delivered).toEqual([]);
  });

  it.each(['auth', 'quota', 'timeout', 'unavailable', 'invalid_response'] as const)(
    'falha %s: nada enviado, motivo registrado, sem reenvio',
    async (reason) => {
      const { store, caller, delivered, runner } = setup();
      caller.failure = reason;
      const run = store.add({ dueAt: ago(1000) });
      await runner.tick();
      await runner.tick();
      expect(run).toMatchObject({ state: 'failed', reason });
      expect(caller.calls).toBe(1);
      expect(delivered).toEqual([]);
      expect(store.paused).toBe(reason === 'auth');
    },
  );

  it('provedor que lança exceção vira failed (unavailable)', async () => {
    const { store, caller, runner } = setup();
    caller.throws = true;
    const run = store.add({ dueAt: ago(1000) });
    await runner.tick();
    expect(run).toMatchObject({ state: 'failed', reason: 'unavailable' });
  });

  it('reinício: calling com mais de 60 s vira failed (interrupted); recente fica', async () => {
    const { store, runner } = setup({ intervalMs: 60_000 });
    const old = store.add({ dueAt: ago(1000), state: 'calling', callStartedAt: ago(INTERRUPTED_MS + 1) });
    const fresh = store.add({ dueAt: ago(1000), state: 'calling', callStartedAt: ago(5000) });
    await runner.start();
    runner.stop();
    expect(old).toMatchObject({ state: 'failed', reason: 'interrupted' });
    expect(fresh.state).toBe('calling');
  });

  it('a volta expira rascunhos de 24 h', async () => {
    const { store, runner } = setup();
    const run = store.add({ dueAt: ago(1000), state: 'draft', draftText: 'x', draftExpiresAt: ago(1) });
    await runner.tick();
    expect(run.state).toBe('expired');
  });

  it('o intervalo é injetável e dispara as voltas', async () => {
    vi.useFakeTimers();
    const { store, caller, runner } = setup({ intervalMs: 2000 });
    store.add({ dueAt: ago(1000) });
    await runner.start();
    expect(caller.calls).toBe(0);
    await vi.advanceTimersByTimeAsync(2000);
    runner.stop();
    expect(caller.calls).toBe(1);
  });
});
