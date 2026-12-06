// Checagem 2 (resposta recebida), no PostgreSQL real. Somente dados sintéticos.
import { describe, expect, it } from 'vitest';
import { CountingProvider, NOW, Pauses, type Sql, useAgent } from './agent-harness.js';

describe('checagem 2: finishCall', () => {
  const t = useAgent('agent-gate-response');

  const drafts = () => t.rows("SELECT 1 FROM agent_run WHERE state = 'draft'");
  const sends = () => t.rows("SELECT 1 FROM message WHERE origin = 'agent'");

  it('aprovação: grava o rascunho com validade de 24 h e não envia', async () => {
    const storage = await t.prepared();
    const s = await t.scenario(storage);
    const { finish } = await t.drive(s, new CountingProvider());
    expect(finish).toEqual({ outcome: 'draft', expiresAt: new Date(NOW.getTime() + 24 * 3_600_000) });
    expect(await s.state()).toMatchObject({ state: 'draft', draft_text: 'resposta sintetica do provedor simulado' });
    expect(await sends()).toHaveLength(0);
  });

  it('automático: segue para o despacho, ainda sem decisão', async () => {
    const storage = await t.prepared();
    const s = await t.scenario(storage, { mode: 'automatic' });
    const { finish } = await t.drive(s, new CountingProvider());
    expect(finish).toEqual({ outcome: 'proceed', text: 'resposta sintetica do provedor simulado' });
    expect((await s.state()).state).toBe('dispatching');
  });

  const changing = [
    'manual',
    'off',
    'paused',
    'no_accept',
    'no_token',
    'account_disabled',
    'sealed',
    'owner_replied',
  ];
  it.each(changing)('%s entre o início e a resposta: cancelado, 0 envios e 0 rascunhos', async (reason) => {
    const storage = await t.prepared();
    const s = await t.scenario(storage);
    const provider = new CountingProvider();
    const { finish } = await t.drive(s, provider, NOW, {
      afterCall: () => s.mutate(t.changes(s)[reason] as never),
    });
    expect(provider.calls).toBe(1);
    expect(finish).toEqual({ outcome: 'cancelled', reason });
    expect(await s.state()).toMatchObject({ state: 'cancelled', reason, draft_text: null });
    expect(await drafts()).toHaveLength(0);
    expect(await sends()).toHaveLength(0);
  });

  it('trocar o provedor durante a chamada cancela (sem token do novo provedor e, com ele, por versão)', async () => {
    const storage = await t.prepared();
    const s = await t.scenario(storage);
    const swap = (provider: string) => (sql: Sql) =>
      sql('UPDATE agent SET provider = $2 WHERE connection_id = $1', [s.connectionId, provider]).then(() => {});
    const { finish } = await t.drive(s, new CountingProvider(), NOW, {
      afterCall: () => s.mutate(swap('openai')),
    });
    expect(finish).toEqual({ outcome: 'cancelled', reason: 'no_token' });

    const other = await t.scenario(storage, { linkName: `wa-${'b'.repeat(32)}`, owner: 'sentinela.segunda' });
    await t.admin().query(
      "INSERT INTO ai_credential (account_id, provider, secret, mask, created_at) VALUES ($1, 'openai', '\\x00', '••••1111', $2)",
      [other.accountId, NOW],
    );
    const again = await t.drive(other, new CountingProvider(), NOW, {
      afterCall: () =>
        other.mutate((sql) =>
          sql("UPDATE agent SET provider = 'openai' WHERE connection_id = $1", [other.connectionId]).then(() => {}),
        ),
    });
    expect(again.finish).toEqual({ outcome: 'cancelled', reason: 'rule_changed' });
    expect(await drafts()).toHaveLength(0);
  });

  it('marcar e desmarcar durante a chamada também cancela (FR-006)', async () => {
    const storage = await t.prepared();
    const s = await t.scenario(storage);
    const { finish } = await t.drive(s, new CountingProvider(), NOW, {
      afterCall: async () => {
        await s.mutate(t.changes(s).manual as never);
        await s.mutate((sql) => sql('DELETE FROM contact_mark WHERE connection_id = $1', [s.connectionId]).then(() => {}));
      },
    });
    expect(finish).toEqual({ outcome: 'cancelled', reason: 'rule_changed' });
    expect(await drafts()).toHaveLength(0);
    expect(await sends()).toHaveLength(0);
  });

  it('a resposta pausada na trava: mudança concorrente espera e vale só depois (resposta aceita)', async () => {
    const pauses = new Pauses();
    const storage = await t.prepared(pauses);
    const s = await t.scenario(storage);
    expect((await storage.agent.gate.beginCall(s.runId, NOW)).outcome).toBe('call');
    const gate = pauses.pause('agent:finish:locked');
    const finishing = storage.agent.gate.finishCall(s.runId, { ok: true, text: 'texto' }, NOW);
    await gate.reached;
    const marking = s.mutate(t.changes(s).manual as never);
    await t.blocked();
    gate.release();
    expect((await finishing).outcome).toBe('draft');
    await marking;
  });

  it.each([
    ['vazia', '', 'empty'],
    ['só espaços', '   \n', 'empty'],
    ['acima de 4.096', 'x'.repeat(4097), 'too_long'],
  ])('resposta %s: falha com motivo, 0 envios e 0 rascunhos', async (_name, text, reason) => {
    const storage = await t.prepared();
    const s = await t.scenario(storage);
    await storage.agent.gate.beginCall(s.runId, NOW);
    expect(await storage.agent.gate.finishCall(s.runId, { ok: true, text }, NOW)).toEqual({
      outcome: 'failed',
      reason,
    });
    expect(await s.state()).toMatchObject({ state: 'failed', reason, draft_text: null });
    expect(await drafts()).toHaveLength(0);
  });

  it('exatamente 4.096 caracteres é aceito', async () => {
    const storage = await t.prepared();
    const s = await t.scenario(storage);
    await storage.agent.gate.beginCall(s.runId, NOW);
    expect((await storage.agent.gate.finishCall(s.runId, { ok: true, text: 'x'.repeat(4096) }, NOW)).outcome).toBe('draft');
  });

  it.each(['auth', 'quota', 'timeout', 'unavailable', 'invalid_response', 'interrupted'] as const)(
    'falha do provedor (%s): registrada com o motivo e a chamada continua contando',
    async (reason) => {
      const storage = await t.prepared();
      const s = await t.scenario(storage);
      await storage.agent.gate.beginCall(s.runId, NOW);
      expect(await storage.agent.gate.finishCall(s.runId, { ok: false, reason }, NOW)).toEqual({
        outcome: 'failed',
        reason,
      });
      expect(await s.state()).toMatchObject({ state: 'failed', reason });
      expect(await t.rows('SELECT 1 FROM agent_run WHERE call_started_at IS NOT NULL')).toHaveLength(1);
    },
  );

  it('finishCall sem beginCall ou repetida não tem efeito', async () => {
    const storage = await t.prepared();
    const s = await t.scenario(storage);
    expect(await storage.agent.gate.finishCall(s.runId, { ok: true, text: 'a' }, NOW)).toEqual({ outcome: 'absent' });
    await storage.agent.gate.beginCall(s.runId, NOW);
    await storage.agent.gate.finishCall(s.runId, { ok: true, text: 'a' }, NOW);
    expect(await storage.agent.gate.finishCall(s.runId, { ok: true, text: 'b' }, NOW)).toEqual({ outcome: 'absent' });
    expect((await s.state()).draft_text).toBe('a');
  });
});
