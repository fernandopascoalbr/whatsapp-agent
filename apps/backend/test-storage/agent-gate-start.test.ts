// Checagem 1 (início da chamada), no PostgreSQL real. Somente dados sintéticos.
import { describe, expect, it } from 'vitest';
import { CountingProvider, HOUR, NOW, Pauses, useAgent } from './agent-harness.js';

describe('checagem 1: beginCall', () => {
  const t = useAgent('agent-gate-start');

  it('tudo em ordem: uma chamada, estado `calling`, versão registrada', async () => {
    const storage = await t.prepared();
    const s = await t.scenario(storage);
    const provider = new CountingProvider();
    const { begin } = await t.drive(s, provider, NOW, { afterBegin: () => Promise.resolve() });
    expect(begin).toMatchObject({ outcome: 'call', ruleVersion: 0, provider: 'anthropic', mode: 'approval' });
    expect(provider.calls).toBe(1);
  });

  const isolated = [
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
  it.each(isolated)('condição %s isolada: ignorado com o motivo e 0 chamadas', async (reason) => {
    const storage = await t.prepared();
    const s = await t.scenario(storage);
    await s.mutate(t.changes(s)[reason] as never);
    const provider = new CountingProvider();
    const { begin } = await t.drive(s, provider);
    expect(begin).toEqual({ outcome: 'ignored', reason });
    expect(provider.calls).toBe(0);
    expect(await s.state()).toMatchObject({ state: 'ignored', reason });
  });

  it('grupo: ignorado, 0 chamadas', async () => {
    const storage = await t.prepared();
    const s = await t.scenario(storage, { group: true });
    const provider = new CountingProvider();
    expect((await t.drive(s, provider)).begin).toEqual({ outcome: 'ignored', reason: 'group' });
    expect(provider.calls).toBe(0);
  });

  it.each([
    ['not_text', { kind: 'audio', triggerText: null }, 'not_text'],
    ['gatilho de origem celular', { origin: 'phone' }, 'owner_replied'],
    ['gatilho de origem plataforma', { origin: 'platform' }, 'owner_replied'],
    ['gatilho de origem agente', { origin: 'agent' }, 'owner_replied'],
  ])('%s: ignorado, 0 chamadas', async (_name, options, reason) => {
    const storage = await t.prepared();
    const s = await t.scenario(storage, options);
    const provider = new CountingProvider();
    expect((await t.drive(s, provider)).begin).toEqual({ outcome: 'ignored', reason });
    expect(provider.calls).toBe(0);
  });

  it('imagem com legenda é gatilho de texto; imagem sem legenda não', async () => {
    const storage = await t.prepared();
    const captioned = await t.scenario(storage, { kind: 'image', triggerText: 'legenda sintetica' });
    expect((await captioned.storage.agent.gate.beginCall(captioned.runId, NOW)).outcome).toBe('call');
    const plain = await t.scenario(storage, {
      kind: 'image',
      triggerText: null,
      linkName: `wa-${'b'.repeat(32)}`,
      owner: 'sentinela.outra',
    });
    expect(await plain.storage.agent.gate.beginCall(plain.runId, NOW)).toEqual({
      outcome: 'ignored',
      reason: 'not_text',
    });
  });

  it('a resposta da própria execução não é resposta da dona', async () => {
    const storage = await t.prepared();
    const s = await t.scenario(storage);
    await s.message(s.conversationId, { origin: 'agent', at: new Date(NOW.getTime() - 1000), sendKey: s.runId });
    expect((await storage.agent.gate.beginCall(s.runId, NOW)).outcome).toBe('call');
  });

  it('mudança confirmada antes de beginCall: 0 chamadas; depois: 1 chamada e cancelamento na checagem 2', async () => {
    const storage = await t.prepared();
    const before = await t.scenario(storage);
    await before.mutate(t.changes(before).manual as never);
    const none = new CountingProvider();
    expect((await t.drive(before, none)).begin).toMatchObject({ outcome: 'ignored', reason: 'manual' });
    expect(none.calls).toBe(0);

    const after = await t.scenario(storage, {
      linkName: `wa-${'c'.repeat(32)}`,
      owner: 'sentinela.terceira',
    });
    const one = new CountingProvider();
    const result = await t.drive(after, one, NOW, {
      afterBegin: () => after.mutate(t.changes(after).manual as never),
    });
    expect(one.calls).toBe(1);
    expect(result.finish).toEqual({ outcome: 'cancelled', reason: 'manual' });
  });

  it('decisão pausada na trava: a mudança concorrente espera e vale só depois da decisão', async () => {
    const pauses = new Pauses();
    const storage = await t.prepared(pauses);
    const s = await t.scenario(storage);
    const gate = pauses.pause('agent:call:locked');
    const beginning = storage.agent.gate.beginCall(s.runId, NOW);
    await gate.reached;
    const changing = s.mutate(t.changes(s).manual as never);
    await t.blocked();
    gate.release();
    expect((await beginning).outcome).toBe('call');
    await changing;
    expect(await storage.agent.gate.finishCall(s.runId, { ok: true, text: 'texto' }, NOW)).toEqual({
      outcome: 'cancelled',
      reason: 'manual',
    });
  });

  it('execução que não está `waiting` é recusada sem efeito', async () => {
    const storage = await t.prepared();
    const s = await t.scenario(storage);
    expect((await storage.agent.gate.beginCall(s.runId, NOW)).outcome).toBe('call');
    expect(await storage.agent.gate.beginCall(s.runId, NOW)).toEqual({ outcome: 'absent' });
    expect(await storage.agent.gate.beginCall('00000000-0000-4000-8000-000000000000', NOW)).toEqual({
      outcome: 'absent',
    });
  });

  it('só `ignored` por regra não conta nos tetos; chamada iniciada conta e a hora vira com o relógio injetado', async () => {
    const storage = await t.prepared();
    const s = await t.scenario(storage);
    const runs: string[] = [s.runId];
    for (let i = 0; i < 6; i += 1) {
      runs.push(await s.run(s.conversationId, await s.message(s.conversationId), undefined, true));
    }
    for (const id of runs.slice(0, 6)) {
      expect((await storage.agent.gate.beginCall(await s.wake(id), NOW)).outcome).toBe('call');
    }
    expect(await storage.agent.gate.beginCall(await s.wake(runs[6] as string), NOW)).toEqual({
      outcome: 'ignored',
      reason: 'limit',
    });
    // `ignored` por limite não conta: passada uma hora e 1 ms, outra execução passa.
    const later = new Date(NOW.getTime() + HOUR + 1);
    const again = await s.run(s.conversationId, await s.message(s.conversationId));
    expect((await storage.agent.gate.beginCall(again, later)).outcome).toBe('call');
  });
});
