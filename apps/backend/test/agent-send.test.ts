// Envio do agente e aprovação de rascunho, com integração e armazenamento simulados
// (FR-010, FR-011, SC-003, SC-004, US3.1, US4.1, US4.2, US4.4; R9). Somente dados sintéticos.
import { describe, expect, it } from 'vitest';
import { DraftsService } from '../src/features/agent/drafts.service.js';
import { AgentRunner } from '../src/features/agent/runner.service.js';
import { SendLimiter, SEND_LIMIT } from '../src/shared/send-limiter.js';
import { TIMEOUTS } from '../src/integrations/evolution/index.js';
import { OPERATION_MS, type BeginSend, type SendStart, type Storage } from '../src/storage/index.js';
import { FakeAgentStore, FakeAiCaller } from './fake-agent.js';

const NOW = new Date('2026-01-01T12:00:00.000Z');
const ACCOUNT = 'conta-sintetica';
const ago = (ms: number) => new Date(NOW.getTime() - ms);

function setup(options: { instance?: string; sent?: 'sent' | 'failed' | 'unconfirmed' } = {}) {
  const agent = new FakeAgentStore();
  const begins: BeginSend[] = [];
  const lines = new Map<string, { id: string; state: string }>();
  const finished: string[] = [];
  const failed: string[] = [];
  const sentTexts: string[] = [];
  const inbox = {
    beginSend: async (input: BeginSend): Promise<SendStart> => {
      begins.push(input);
      const line = lines.get(input.key);
      if (line) return { outcome: 'existing', item: { id: line.id, send: { state: line.state } } as never };
      if (!input.allow()) return { outcome: 'limited' };
      const id = `linha-${lines.size}`;
      lines.set(input.key, { id, state: 'sending' });
      return { outcome: 'started', id, number: '5511999990001', item: { id } as never };
    },
    finishSend: async ({ id }: { id: string }) => {
      finished.push(id);
      for (const line of lines.values()) if (line.id === id) line.state = 'sent';
      return 'sent' as const;
    },
    failSend: async (id: string, state: string) => {
      failed.push(`${id}:${state}`);
    },
  };
  const storage = {
    agent,
    inbox,
    connections: { findLink: async () => ({ name: 'wa-x', state: 'linked' }) },
  } as unknown as Storage;
  const evolution = {
    instanceState: async () => options.instance ?? 'open',
    sendText: async (_name: string, _number: string, text: string) => {
      sentTexts.push(text);
      const outcome = options.sent ?? 'sent';
      return outcome === 'sent' ? { outcome, id: `ext-${sentTexts.length}` } : outcome === 'failed' ? { outcome, error: 'REJECTED' } : { outcome };
    },
  };
  const limiter = new SendLimiter();
  limiter.clock = () => NOW.getTime();
  const drafts = new DraftsService(storage, evolution as never, limiter);
  drafts.clock = () => NOW;
  const caller = new FakeAiCaller();
  const runner = new AgentRunner(agent, caller, drafts, { clock: () => NOW });
  return { agent, begins, lines, finished, failed, sentTexts, drafts, runner, caller, limiter };
}

describe('envio do agente', () => {
  it('automático: envia uma vez pelo caminho da 005, origem agent, chave = execução', async () => {
    const t = setup();
    const run = t.agent.add({ dueAt: ago(1000) });
    await t.runner.tick();
    expect(t.sentTexts).toEqual([t.caller.text]);
    expect(t.begins).toMatchObject([{ key: run.id, origin: 'agent', text: t.caller.text }]);
    expect(t.finished).toHaveLength(1);
    expect(run.state).toBe('sent');
    await t.runner.tick();
    expect(t.sentTexts).toHaveLength(1);
  });

  it('idempotente: repetir o despacho com a mesma chave não reenvia', async () => {
    const t = setup();
    const run = t.agent.add({ dueAt: ago(1000) });
    await t.runner.tick();
    const start = { outcome: 'dispatch', runId: run.id, text: t.caller.text, origin: 'agent', accountId: ACCOUNT, connectionId: 'c', conversationId: 'v' } as const;
    expect(await t.drafts.deliver(start)).toBe('sent');
    expect(t.sentTexts).toHaveLength(1);
  });

  it('teto de 20 por minuto da 005: o excedente vira failed (send_failed), sem envio', async () => {
    const t = setup();
    for (let i = 0; i < SEND_LIMIT; i += 1) t.limiter.allow(ACCOUNT);
    const run = t.agent.add({ dueAt: ago(1000) });
    await t.runner.tick();
    expect(run).toMatchObject({ state: 'failed', reason: 'send_failed' });
    expect(t.sentTexts).toEqual([]);
  });

  it('instância fora do ar ou envio recusado: failed (send_failed), sem reenvio', async () => {
    for (const options of [{ instance: 'closed' }, { sent: 'failed' as const }, { sent: 'unconfirmed' as const }]) {
      const t = setup(options);
      const run = t.agent.add({ dueAt: ago(1000) });
      await t.runner.tick();
      await t.runner.tick();
      expect(run).toMatchObject({ state: 'failed', reason: 'send_failed' });
      expect(t.sentTexts.length).toBeLessThanOrEqual(1);
    }
  });

  it('aprovação: grava o rascunho e 0 envios até aprovar (SC-004); aprovar envia uma vez', async () => {
    const t = setup();
    const run = t.agent.add({ dueAt: ago(1000), mode: 'approval' });
    await t.runner.tick();
    expect(run.state).toBe('draft');
    expect(t.sentTexts).toEqual([]);
    expect(t.begins).toEqual([]);
    const [first, second] = await Promise.all([t.drafts.approve(ACCOUNT, run.id), t.drafts.approve(ACCOUNT, run.id)]);
    expect([first.outcome, second.outcome].sort()).toEqual(['refused', 'sent']);
    expect(t.sentTexts).toEqual([t.caller.text]);
    expect(t.begins[0]).toMatchObject({ key: run.id, origin: 'agent' });
  });

  it('aprovação editada: origem platform, chave = execução, texto editado', async () => {
    const t = setup();
    const run = t.agent.add({ dueAt: ago(1000), mode: 'approval' });
    await t.runner.tick();
    expect(await t.drafts.approve(ACCOUNT, run.id, 'texto editado sintetico')).toMatchObject({ outcome: 'sent' });
    expect(t.begins[0]).toMatchObject({ key: run.id, origin: 'platform', text: 'texto editado sintetico' });
    expect(t.sentTexts).toEqual(['texto editado sintetico']);
  });

  it('aprovação: texto editado fora de 1 a 4.096 é recusado; conta alheia não vê a execução', async () => {
    const t = setup();
    const run = t.agent.add({ dueAt: ago(1000), mode: 'approval' });
    await t.runner.tick();
    expect(await t.drafts.approve(ACCOUNT, run.id, '   ')).toEqual({ outcome: 'refused' });
    expect(await t.drafts.approve(ACCOUNT, run.id, 'a'.repeat(4097))).toEqual({ outcome: 'refused' });
    expect(await t.drafts.approve('outra-conta', run.id)).toEqual({ outcome: 'absent' });
    expect(run.state).toBe('draft');
    expect(await t.drafts.approve(ACCOUNT, run.id, 'a'.repeat(4096))).toMatchObject({ outcome: 'sent' });
  });

  it('aprovação de rascunho com 24 h: expired, sem envio', async () => {
    const t = setup();
    const run = t.agent.add({ dueAt: ago(1000), state: 'draft', draftText: 'x', draftExpiresAt: ago(1) });
    expect(await t.drafts.approve(ACCOUNT, run.id)).toEqual({ outcome: 'expired' });
    expect(t.sentTexts).toEqual([]);
  });

  it('R9: os prazos somados da aprovação não passam de 45 s', () => {
    // beginDispatch, vínculo, estado, beginSend, sendText, finishSend e settle.
    const total = OPERATION_MS * 5 + TIMEOUTS.state + TIMEOUTS.send;
    expect(total).toBeLessThanOrEqual(45_000);
  });
});
