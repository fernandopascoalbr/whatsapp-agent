// Retenção do agente no PostgreSQL real (T027; FR-013, FR-015, SC-006, US6.2, US7.2): marca, rascunhos e
// registros saem com a mensagem, o descarte e "apagar tudo"; `check:retention` real sem resíduo. Sintético.
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
// @ts-expect-error módulo .mjs sem declaração de tipos
import { INVENTORY_QUERY, inventoryProblems, ROWS_QUERY, rowProblems } from '../../../infra/scripts/check-retention.mjs';
import { HOUR, later, NOW, useAgent } from './agent-harness.js';

const DAY = 24 * HOUR;
const PAGE = { limit: 50 };

describe('retenção do agente', () => {
  const t = useAgent('agent-retention');

  const lines = async (sql: string) =>
    (await t.admin().query({ text: sql, rowMode: 'array' })).rows.map((row) => String(row[0]));
  /** Resíduos do conteúdo e do agente; contas e acessos sintéticos (hash e horário fixos) ficam de fora. */
  const problems = async () =>
    [...inventoryProblems(await lines(INVENTORY_QUERY)), ...rowProblems(await lines(ROWS_QUERY))].filter(
      (line: string) => !/^app\.public\.(account|access)\./.test(line),
    );

  async function purgeAll(storage: Awaited<ReturnType<typeof t.prepared>>, now: Date) {
    while ((await storage.inbox.purge(now)) > 0);
  }

  async function setup(mode: 'approval' | 'automatic' = 'approval') {
    const storage = await t.prepared();
    const s = await t.scenario(storage, { mode });
    const contactId = (await t.rows('SELECT id FROM contact WHERE connection_id = $1', [s.connectionId]))[0]
      ?.id as string;
    return { storage, s, contactId };
  }

  it('o descarte apaga a marca quando nenhum contato do número resta, e execução cai com a mensagem', async () => {
    const { storage, s, contactId } = await setup();
    await storage.agent.setManual(s.accountId, contactId, true, s.access, NOW);
    await t.admin().query("UPDATE agent_run SET state = 'draft', draft_text = 'SENTINELA-rascunho', draft_expires_at = $2 WHERE id = $1", [
      s.runId, later(DAY),
    ]);
    // Dentro do prazo: nada some.
    await purgeAll(storage, NOW);
    expect(await t.count('contact_mark')).toBe(1);
    expect(await t.count('agent_run')).toBe(1);
    // 31 dias depois (retenção de 30): mensagem, conversa, contato, marca e execução saem.
    const after = later(31 * DAY);
    await purgeAll(storage, after);
    for (const table of ['message', 'conversation', 'contact', 'contact_mark', 'agent_run']) {
      expect(await t.count(table), table).toBe(0);
    }
    expect(await problems()).toEqual([]);
  });

  it('a marca fica enquanto outro contato do mesmo número resta na conexão', async () => {
    const { storage, s, contactId } = await setup();
    await storage.agent.setManual(s.accountId, contactId, true, s.access, NOW);
    // Contato do mesmo número no selo seguinte, com mensagem recente.
    await t.admin().query('UPDATE connection SET seal = 1 WHERE id = $1', [s.connectionId]);
    const contact = randomUUID();
    const conversation = randomUUID();
    const at = later(30 * DAY);
    await t.admin().query('INSERT INTO contact (id, connection_id, seal, number, created_at) VALUES ($1, $2, 1, $3, $4)', [
      contact, s.connectionId, s.number, at,
    ]);
    await t.admin().query(
      `INSERT INTO conversation (id, connection_id, seal, kind, contact_id, last_at) VALUES ($1, $2, 1, 'direct', $3, $4)`,
      [conversation, s.connectionId, contact, at],
    );
    await t.admin().query(
      `INSERT INTO message (id, connection_id, conversation_id, seal, external_id, at, origin, kind, text)
       VALUES ($1, $2, $3, 1, 'novo', $4, 'received', 'text', 'texto')`,
      [randomUUID(), s.connectionId, conversation, at],
    );
    await purgeAll(storage, later(31 * DAY));
    expect(await t.count('contact')).toBe(1);
    expect(await t.count('contact_mark')).toBe(1);
    // O último contato vai embora: a marca vai junto.
    await purgeAll(storage, later(62 * DAY));
    expect(await t.count('contact')).toBe(0);
    expect(await t.count('contact_mark')).toBe(0);
    expect(await problems()).toEqual([]);
  });

  it('apagar tudo: marcas saem na hora; rascunhos e registros ficam ilegíveis e caem no descarte', async () => {
    const { storage, s, contactId } = await setup();
    await storage.agent.setManual(s.accountId, contactId, true, s.access, NOW);
    await t.admin().query("UPDATE agent_run SET state = 'draft', draft_text = 'SENTINELA-rascunho', draft_expires_at = $2 WHERE id = $1", [
      s.runId, later(DAY),
    ]);
    expect((await storage.agent.listDrafts(s.accountId, PAGE, NOW)).items).toHaveLength(1);
    expect(await storage.inbox.erase(s.accountId, s.access, NOW)).toBe(true);
    expect(await t.count('contact_mark')).toBe(0);
    expect((await storage.agent.listDrafts(s.accountId, PAGE, NOW)).items).toEqual([]);
    expect((await storage.agent.listRuns(s.accountId, PAGE, NOW)).items).toEqual([]);
    expect((await storage.agent.config.settings(s.accountId)).pendingCount).toBe(0);
    await purgeAll(storage, NOW);
    for (const table of ['message', 'conversation', 'contact', 'agent_run']) {
      expect(await t.count(table), table).toBe(0);
    }
    expect(await problems()).toEqual([]);
  });

  it('selagem (redefinição de senha): registros e rascunhos antigos ficam ilegíveis; a marca sobrevive', async () => {
    const { storage, s, contactId } = await setup();
    await storage.agent.setManual(s.accountId, contactId, true, s.access, NOW);
    await t.admin().query("UPDATE agent_run SET state = 'draft', draft_text = 'SENTINELA-rascunho', draft_expires_at = $2 WHERE id = $1", [
      s.runId, later(DAY),
    ]);
    await t.admin().query('UPDATE connection SET seal = seal + 1 WHERE id = $1', [s.connectionId]);
    expect((await storage.agent.listDrafts(s.accountId, PAGE, NOW)).items).toEqual([]);
    expect((await storage.agent.listRuns(s.accountId, PAGE, NOW)).items).toEqual([]);
    expect((await storage.agent.config.settings(s.accountId)).pendingCount).toBe(0);
    expect(await storage.agent.reject(s.accountId, s.runId, s.access, NOW)).toBe('unavailable');
    expect(await t.count('contact_mark')).toBe(1);
  });

  it('execução em andamento cuja mensagem foi apagada termina sem envio', async () => {
    const { storage, s } = await setup('automatic');
    const begin = await storage.agent.gate.beginCall(s.runId, NOW);
    expect(begin.outcome).toBe('call');
    // O descarte (ou "apagar tudo") leva a mensagem de gatilho no meio da chamada ao provedor.
    await t.admin().query('DELETE FROM message WHERE id = $1', [s.triggerId]);
    expect(await t.count('agent_run')).toBe(0);
    expect(await storage.agent.gate.finishCall(s.runId, { ok: true, text: 'SENTINELA-resposta' }, NOW)).toEqual({
      outcome: 'absent',
    });
    expect(await storage.agent.gate.beginDispatch(s.runId, NOW)).toEqual({ outcome: 'absent' });
    expect(await t.count('message')).toBe(0);
    await purgeAll(storage, NOW);
    expect(await problems()).toEqual([]);
  });
});
