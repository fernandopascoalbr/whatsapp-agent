// Obsolescência e expiração de rascunhos (T013; FR-021, FR-022, US4.3), no PostgreSQL real.
// Somente dados sintéticos.
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { direct, later, LINK, NOW, useAgent } from './agent-harness.js';
import { HOUR } from './agent-harness.js';

const EVENT = 'messages.upsert';
const KEY = () => randomUUID();

describe('rascunho obsoleto e expiração', () => {
  const t = useAgent('agent-obsolete');

  /** Conexão pronta com uma execução em rascunho (modo aprovação) numa conversa individual. */
  async function drafted(storage?: Awaited<ReturnType<typeof t.prepared>>, index = 0) {
    storage ??= await t.prepared();
    const s = await t.scenario(
      storage,
      index === 0 ? { mode: 'approval' } : { mode: 'approval', owner: `dona${index}`, linkName: `wa-${String(index).repeat(32)}` },
    );
    await storage.agent.gate.beginCall(s.runId, NOW);
    await storage.agent.gate.finishCall(s.runId, { ok: true, text: 'rascunho sintetico' }, NOW);
    expect((await s.state()).state).toBe('draft');
    return { storage, s };
  }
  const begin = (s: Awaited<ReturnType<typeof drafted>>['s'], key: string, now = NOW) =>
    s.storage.inbox.beginSend({
      accountId: s.accountId,
      conversationId: s.conversationId,
      linkName: LINK,
      key,
      text: 'envio sintetico',
      now,
      allow: () => true,
    });

  it('nova mensagem do contato torna o rascunho obsoleto e agenda a próxima execução', async () => {
    const { storage, s } = await drafted();
    await storage.recordNotice(LINK, EVENT, false, direct('novo', { chat: { kind: 'direct', number: s.number, name: null } }), later(120_000));
    expect(await s.state()).toMatchObject({ state: 'obsolete', reason: 'replaced' });
    const runs = await t.rows('SELECT state FROM agent_run ORDER BY created_at, id');
    expect(runs.map((r) => r.state).sort()).toEqual(['obsolete', 'waiting']);
  });

  it('fromMe de origem celular: rascunho obsoleto e execução waiting cancelada', async () => {
    const { storage, s } = await drafted();
    const other = await s.message(s.conversationId, { at: later(10_000) });
    const waiting = await s.run(s.conversationId, other);
    await storage.recordNotice(
      LINK, EVENT, false,
      direct('minha', { fromMe: true, chat: { kind: 'direct', number: s.number, name: null } }),
      later(120_000),
    );
    expect(await s.state()).toMatchObject({ state: 'obsolete', reason: 'owner_replied' });
    expect(await s.state(waiting)).toMatchObject({ state: 'cancelled', reason: 'owner_replied' });
  });

  it('envio manual (chave que não é de execução) obsoleta o rascunho e cancela a waiting', async () => {
    const { s } = await drafted();
    const other = await s.message(s.conversationId, { at: later(10_000) });
    const waiting = await s.run(s.conversationId, other);
    expect((await begin(s, KEY())).outcome).toBe('started');
    expect(await s.state()).toMatchObject({ state: 'obsolete', reason: 'owner_replied' });
    expect(await s.state(waiting)).toMatchObject({ state: 'cancelled' });
  });

  it('aprovação (chave = execução, origem agent ou platform editada) não obsoleta nem cancela nada', async () => {
    const shared = await t.prepared();
    for (const [index, edited] of [undefined, 'texto editado sintetico'].entries()) {
      const { storage, s } = await drafted(shared, index);
      const other = await s.message(s.conversationId, { at: later(10_000) });
      const waiting = await s.run(s.conversationId, other);
      const start = await storage.agent.gate.beginDispatch(s.runId, NOW, edited);
      expect(start).toMatchObject({ outcome: 'dispatch', origin: edited ? 'platform' : 'agent' });
      if (start.outcome !== 'dispatch') throw new Error('esperado dispatch');
      const sent = await storage.inbox.beginSend({
        accountId: s.accountId, conversationId: s.conversationId, linkName: s.linkName, key: s.runId,
        text: start.text, now: NOW, origin: start.origin, allow: () => true,
      });
      expect(sent.outcome).toBe('started');
      expect(await s.state(waiting)).toMatchObject({ state: 'waiting' });
      expect(await s.state()).toMatchObject({ state: 'dispatching' });
    }
  });

  it('a resposta do agente reconciliada como fromMe não cria gatilho nem obsoleta', async () => {
    const { storage, s } = await drafted();
    const start = await storage.agent.gate.beginDispatch(s.runId, NOW);
    if (start.outcome !== 'dispatch') throw new Error('esperado dispatch');
    const sent = await storage.inbox.beginSend({
      accountId: s.accountId, conversationId: s.conversationId, linkName: s.linkName, key: s.runId,
      text: start.text, now: NOW, origin: 'agent', allow: () => true,
    });
    if (sent.outcome !== 'started') throw new Error('esperado started');
    await storage.inbox.failSend(sent.id, 'unconfirmed', null);
    const before = await t.count('agent_run');
    await storage.recordNotice(
      LINK, EVENT, false,
      direct('eco', { fromMe: true, text: start.text, chat: { kind: 'direct', number: s.number, name: null } }),
      later(30_000),
    );
    expect(await t.count('agent_run')).toBe(before);
    expect(await s.state()).toMatchObject({ state: 'dispatching' });
    const rows = await t.rows("SELECT origin, send_state, external_id FROM message WHERE send_key = $1", [s.runId]);
    expect(rows).toEqual([{ origin: 'agent', send_state: 'sent', external_id: 'eco' }]);
  });

  it('fromMe que chega antes da confirmação do envio do agente não cancela a próxima execução', async () => {
    const { storage, s } = await drafted();
    const start = await storage.agent.gate.beginDispatch(s.runId, NOW);
    if (start.outcome !== 'dispatch') throw new Error('esperado dispatch');
    await storage.inbox.beginSend({
      accountId: s.accountId, conversationId: s.conversationId, linkName: s.linkName, key: s.runId,
      text: start.text, now: NOW, origin: 'agent', allow: () => true,
    });
    const other = await s.message(s.conversationId, { at: later(10_000) });
    const waiting = await s.run(s.conversationId, other);
    await storage.recordNotice(
      LINK, EVENT, false,
      direct('antes', { fromMe: true, text: start.text, chat: { kind: 'direct', number: s.number, name: null } }),
      later(30_000),
    );
    expect(await s.state(waiting)).toMatchObject({ state: 'waiting' });
  });

  it('expiração em 24 h por varredura; aprovação depois dela é expired', async () => {
    const { storage, s } = await drafted();
    expect(await storage.agent.expireDrafts(new Date(NOW.getTime() + 24 * HOUR - 1))).toBe(0);
    expect(await storage.agent.expireDrafts(new Date(NOW.getTime() + 24 * HOUR))).toBe(1);
    expect(await s.state()).toMatchObject({ state: 'expired' });
    const again = await drafted(storage, 1);
    expect(await again.storage.agent.gate.beginDispatch(again.s.runId, new Date(NOW.getTime() + 25 * HOUR))).toEqual({
      outcome: 'expired',
    });
  });

  it('pausa por token recusado: agente pausado, versão incrementada e rascunhos obsoletos', async () => {
    const { storage, s } = await drafted();
    const other = await s.message(s.conversationId, { at: later(10_000) });
    const second = await s.run(s.conversationId, other, 'approval');
    await storage.agent.gate.beginCall(second, NOW);
    await storage.agent.gate.finishCall(second, { ok: false, reason: 'auth' }, NOW);
    const agent = (await t.rows('SELECT paused_reason, rule_version FROM agent'))[0];
    expect(agent).toMatchObject({ paused_reason: 'auth', rule_version: 1 });
    expect(await s.state(second)).toMatchObject({ state: 'failed', reason: 'auth' });
    expect(await s.state()).toMatchObject({ state: 'obsolete', reason: 'paused' });
  });
});
