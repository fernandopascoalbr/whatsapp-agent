// Registro de execuções no PostgreSQL real (T029; FR-016, US7.1): selo vigente, prazo, cursor, sem texto,
// escopo da conta e contador de pendentes. Dados sintéticos.
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { HOUR, later, NOW, useAgent } from './agent-harness.js';

const DAY = 24 * HOUR;

describe('registro de execuções', () => {
  const t = useAgent('agent-runs');

  async function setup() {
    const storage = await t.prepared();
    const s = await t.scenario(storage, { mode: 'approval' });
    /** Mais uma execução da conta, já num estado, com horário de criação dado. */
    let counter = 0;
    async function add(state: string, reason: string | null, createdAt: Date, extra = '') {
      counter += 1;
      const conversation = await s.conversation({ number: `5511988${String(counter).padStart(6, '0')}` });
      const trigger = await s.message(conversation);
      const id = randomUUID();
      await t.admin().query(
        `INSERT INTO agent_run (id, connection_id, conversation_id, trigger_message_id, seal, state, reason, mode,
           due_at, draft_text, draft_expires_at, created_at, updated_at)
         VALUES ($1, $2, $3, $4, 0, $5, $6, 'approval', $7, $8, $9, $7, $7)`,
        [id, s.connectionId, conversation, trigger, state, reason, createdAt, extra ? 'SENTINELA-texto' : null, extra ? later(DAY) : null],
      );
      return id;
    }
    return { storage, s, add };
  }

  it('lista das mais novas, com cursor, sem texto, só o selo vigente e o prazo', async () => {
    const { storage, s, add } = await setup();
    const a = await add('sent', null, later(-5000));
    const b = await add('ignored', 'out_of_window', later(-4000));
    const c = await add('draft', null, later(-3000), 'texto');
    const d = await add('failed', 'quota', later(-2000));
    await t.admin().query('UPDATE agent_run SET created_at = $2 WHERE id = $1', [s.runId, later(-40 * DAY)]);
    const first = await storage.agent.listRuns(s.accountId, { limit: 2 }, NOW);
    expect(first.items.map((item) => item.id)).toEqual([d, c]);
    expect(first.items[0]).toMatchObject({ state: 'failed', reason: 'quota', mode: 'approval' });
    expect(Object.keys(first.items[0] ?? {}).sort()).toEqual(['at', 'conversationId', 'id', 'mode', 'reason', 'state']);
    const rest = await storage.agent.listRuns(s.accountId, { limit: 50, ...(first.next ? { before: first.next } : {}) }, NOW);
    expect(rest.items.map((item) => item.id)).toEqual([b, a]);
    expect(rest.next).toBeNull();
    // Selo mudado: tudo ilegível.
    await t.admin().query('UPDATE connection SET seal = seal + 1 WHERE id = $1', [s.connectionId]);
    expect((await storage.agent.listRuns(s.accountId, { limit: 50 }, NOW)).items).toEqual([]);
  });

  it('rascunhos: só draft vigente e não vencido; pendingCount acompanha', async () => {
    const { storage, s, add } = await setup();
    const keep = await add('draft', null, later(-3000), 'texto');
    await add('sent', null, later(-2000));
    const old = await add('draft', null, later(-1000), 'texto');
    await t.admin().query('UPDATE agent_run SET draft_expires_at = $2 WHERE id = $1', [old, later(-1)]);
    const drafts = await storage.agent.listDrafts(s.accountId, { limit: 50 }, NOW);
    expect(drafts.items.map((item) => item.id)).toEqual([keep]);
    expect(drafts.items[0]).toMatchObject({ text: 'SENTINELA-texto' });
    expect((await storage.agent.config.settings(s.accountId)).pendingCount).toBe(2);
  });

  it('outra conta não vê nem rejeita as execuções da primeira', async () => {
    const { storage, s, add } = await setup();
    const draft = await add('draft', null, later(-3000), 'texto');
    const other = await t.linked(storage, { name: `wa-${'b'.repeat(32)}`, owner: 'sentinela.outra' });
    expect((await storage.agent.listRuns(other.owner.id, { limit: 50 }, NOW)).items).toEqual([]);
    expect((await storage.agent.listDrafts(other.owner.id, { limit: 50 }, NOW)).items).toEqual([]);
    expect(await storage.agent.reject(other.owner.id, draft, other.access, NOW)).toBe('absent');
    expect(await storage.agent.reject(s.accountId, randomUUID(), s.access, NOW)).toBe('absent');
    expect(await t.rows('SELECT state FROM agent_run WHERE id = $1', [draft])).toEqual([{ state: 'draft' }]);
  });

  it('rejeitar: draft vira rejected uma vez; repetir, expirado e outro estado são unavailable', async () => {
    const { storage, s, add } = await setup();
    const draft = await add('draft', null, later(-3000), 'texto');
    expect(await storage.agent.reject(s.accountId, draft, s.access, NOW)).toBe('rejected');
    expect(await t.rows('SELECT state, reason, decision FROM agent_run WHERE id = $1', [draft])).toEqual([
      { state: 'rejected', reason: 'user', decision: 'rejected' },
    ]);
    expect(await storage.agent.reject(s.accountId, draft, s.access, NOW)).toBe('unavailable');
    expect(await storage.agent.gate.beginDispatch(draft, NOW, undefined, s.accountId)).toEqual({ outcome: 'refused' });
    const expired = await add('draft', null, later(-2000), 'texto');
    await t.admin().query('UPDATE agent_run SET draft_expires_at = $2 WHERE id = $1', [expired, later(-1)]);
    expect(await storage.agent.reject(s.accountId, expired, s.access, NOW)).toBe('unavailable');
    expect(await t.rows('SELECT state FROM agent_run WHERE id = $1', [expired])).toEqual([{ state: 'expired' }]);
    expect(await storage.agent.reject(s.accountId, s.runId, s.access, NOW)).toBe('unavailable');
    expect(await storage.agent.reject(s.accountId, draft, Buffer.from('sem-acesso'), NOW)).toBe('denied');
  });

  it('rejeitar e aprovar em paralelo: só um vence', async () => {
    const { storage, s, add } = await setup();
    const draft = await add('draft', null, later(-3000), 'texto');
    const [rejected, approved] = await Promise.all([
      storage.agent.reject(s.accountId, draft, s.access, NOW),
      storage.agent.gate.beginDispatch(draft, NOW, undefined, s.accountId),
    ]);
    const won = [rejected === 'rejected', approved.outcome === 'dispatch'];
    expect(won.filter(Boolean)).toHaveLength(1);
  });
});
