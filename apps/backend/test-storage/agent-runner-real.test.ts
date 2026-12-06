// AgentRunner real sobre o AgentStore do PostgreSQL real (pendência da fase 9): ciclo completo da execução
// vencida, aprovação x automático, regra mudada antes da chamada e recuperação de chamada interrompida.
// Provedor e envio são simulados e contáveis; somente dados sintéticos.
import { describe, expect, it } from 'vitest';
import { AgentRunner } from '../src/features/agent/runner.service.js';
import type { CallOutcome, DispatchStart } from '../src/storage/agent.js';
import { CountingProvider, direct, later, LINK, useAgent } from './agent-harness.js';

const EVENT = 'messages.upsert';
const SECOND = 1000;

function wire(storage: Awaited<ReturnType<ReturnType<typeof useAgent>['prepared']>>, now: Date) {
  const provider = new CountingProvider();
  const delivered: DispatchStart[] = [];
  const caller = {
    call: async (): Promise<CallOutcome> => ({ ok: true, text: provider.call() }),
  };
  const dispatcher = {
    deliver: async (start: DispatchStart) => {
      delivered.push(start);
      await storage.agent.settle(start.runId, 'sent', now);
      return 'sent' as const;
    },
  };
  const runner = new AgentRunner(storage.agent, caller, dispatcher, { clock: () => now });
  return { provider, delivered, runner };
}

describe('AgentRunner sobre o PostgreSQL real', () => {
  const t = useAgent('agent-runner-real');

  it('automático: gatilho da coleta vence, uma chamada, um envio, estado sent; segunda volta não repete', async () => {
    const storage = await t.prepared();
    const a = await t.armed(storage, 'automatic');
    const arrival = later(60 * SECOND);
    await storage.recordNotice(LINK, EVENT, false, direct('m1'), arrival);
    const { provider, delivered, runner } = wire(storage, later(80 * SECOND));
    await runner.tick();
    await runner.tick();
    expect(provider.calls).toBe(1);
    expect(delivered).toHaveLength(1);
    expect(delivered[0]?.text).toBe(provider.text);
    expect((await a.runs()).map((r) => r.state)).toEqual(['sent']);
  });

  it('aprovação: grava o rascunho, não envia', async () => {
    const storage = await t.prepared();
    const a = await t.armed(storage, 'approval');
    await storage.recordNotice(LINK, EVENT, false, direct('m1'), later(60 * SECOND));
    const { provider, delivered, runner } = wire(storage, later(80 * SECOND));
    await runner.tick();
    expect(provider.calls).toBe(1);
    expect(delivered).toHaveLength(0);
    const [run] = await a.runs();
    expect(run?.state).toBe('draft');
    expect((await t.rows('SELECT draft_text FROM agent_run'))[0]?.draft_text).toBe(provider.text);
  });

  it('antes do prazo nada acontece', async () => {
    const storage = await t.prepared();
    const a = await t.armed(storage, 'automatic');
    await storage.recordNotice(LINK, EVENT, false, direct('m1'), later(60 * SECOND));
    const { provider, runner } = wire(storage, later(65 * SECOND));
    await runner.tick();
    expect(provider.calls).toBe(0);
    expect((await a.runs()).map((r) => r.state)).toEqual(['waiting']);
  });

  it('regra mudada antes da chamada (contato manual): 0 chamadas, 0 envios, execução ignorada', async () => {
    const storage = await t.prepared();
    const a = await t.armed(storage, 'automatic');
    await storage.recordNotice(LINK, EVENT, false, direct('m1'), later(60 * SECOND));
    const [contact] = await t.rows('SELECT number FROM contact');
    await t.admin().query('INSERT INTO contact_mark (connection_id, number, created_at) VALUES ($1, $2, $3)', [
      a.connectionId,
      contact?.number,
      later(61 * SECOND),
    ]);
    const { provider, delivered, runner } = wire(storage, later(80 * SECOND));
    await runner.tick();
    expect(provider.calls).toBe(0);
    expect(delivered).toHaveLength(0);
    expect((await a.runs())[0]?.state).toBe('ignored');
  });

  it('recuperação: chamada interrompida há mais de 60 s vira failed e não volta a ser chamada', async () => {
    const storage = await t.prepared();
    const a = await t.armed(storage, 'automatic');
    await storage.recordNotice(LINK, EVENT, false, direct('m1'), later(60 * SECOND));
    await t.admin().query("UPDATE agent_run SET state = 'calling', call_started_at = $1", [later(0)]);
    const { provider, runner } = wire(storage, later(200 * SECOND));
    await runner.start();
    runner.stop();
    await runner.tick();
    expect(provider.calls).toBe(0);
    expect((await a.runs())[0]?.state).toBe('failed');
  });

  it('dois executores sobre a mesma execução: uma só chamada e um só envio', async () => {
    const storage = await t.prepared();
    await t.armed(storage, 'automatic');
    await storage.recordNotice(LINK, EVENT, false, direct('m1'), later(60 * SECOND));
    const now = later(80 * SECOND);
    const one = wire(storage, now);
    const two = wire(storage, now);
    await Promise.all([one.runner.tick(), two.runner.tick()]);
    expect(one.provider.calls + two.provider.calls).toBe(1);
    expect(one.delivered.length + two.delivered.length).toBe(1);
  });
});
