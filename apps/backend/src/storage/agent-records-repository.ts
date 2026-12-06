/** Marcas de contato manual, rascunhos pendentes e registro de execuções do agente (FR-013, FR-011, FR-016). */
import type { AgentRunReason, AgentRunState, AgentStore, DraftItem, RunItem } from './agent.js';
import { bumpRuleVersion, loadRun, lockConnection, setState } from './agent-sql.js';
import type { Cursor, Page, Paged } from './inbox.js';
import { directContact } from './inbox-agent-sql.js';
import { lockAccess, transaction, type Use } from './transaction.js';

type Records = Pick<AgentStore, 'setManual' | 'listDrafts' | 'reject' | 'listRuns'>;

function paged<T>(rows: T[], page: Page, cursorOf: (row: T) => Cursor): Paged<T> {
  const items = rows.slice(0, page.limit);
  const last = items[items.length - 1];
  return { items, next: rows.length > page.limit && last ? cursorOf(last) : null };
}

/** Parâmetros: `$1` conta, `$2` agora; a página acrescenta o cursor depois. */
function listArgs(accountId: string, page: Page, now: Date) {
  const values: unknown[] = [accountId, now];
  const cursor = page.before
    ? `AND (r.created_at, r.id) < ($${values.push(page.before.at)}::timestamptz, $${values.push(page.before.id)}::uuid)`
    : '';
  return { values, cursor, limit: page.limit + 1 };
}

export const agentRecords = (use: Use): Records => ({
  setManual: (accountId, contactId, manual, access, now) =>
    use((query) =>
      transaction(query, async () => {
        if (!(await lockAccess(query, access, now))) return 'denied';
        const found = await directContact(query, accountId, contactId, now);
        if (!found) return 'absent';
        // Mesma ordem de toda mudança de regra: conta, conexão; só então a marca e o contador.
        if (!(await lockConnection(query, found.connectionId))) return 'absent';
        const done = manual
          ? await query(
              `INSERT INTO contact_mark (connection_id, number, created_at) VALUES ($1, $2, $3)
               ON CONFLICT (connection_id, number) DO NOTHING`,
              [found.connectionId, found.number, now],
            )
          : await query('DELETE FROM contact_mark WHERE connection_id = $1 AND number = $2', [
              found.connectionId,
              found.number,
            ]);
        if ((done.rowCount ?? 0) > 0) await bumpRuleVersion(query, found.connectionId);
        return 'saved';
      }),
    ),

  listDrafts: (accountId, page, now) =>
    use(async (query) => {
      const { values, cursor, limit } = listArgs(accountId, page, now);
      const { rows } = await query(
        `SELECT r.id, r.conversation_id, r.draft_text, r.draft_expires_at, r.created_at
         FROM connection c JOIN agent_run r ON r.connection_id = c.id AND r.seal = c.seal
         WHERE c.account_id = $1 AND r.state = 'draft' AND r.draft_expires_at > $2
           AND r.created_at > $2::timestamptz - c.retention_days * interval '1 day' ${cursor}
         ORDER BY r.created_at DESC, r.id DESC LIMIT ${limit}`,
        values,
      );
      const items = rows.map(
        (row): DraftItem => ({
          id: row.id as string,
          conversationId: row.conversation_id as string,
          text: row.draft_text as string,
          createdAt: row.created_at as Date,
          expiresAt: row.draft_expires_at as Date,
        }),
      );
      return paged(items, page, (item) => ({ at: item.createdAt, id: item.id }));
    }),

  reject: (accountId, runId, access, now) =>
    use((query) =>
      transaction(query, async () => {
        if (!(await lockAccess(query, access, now))) return 'denied';
        const owned = await query(
          `SELECT r.connection_id FROM agent_run r JOIN connection c ON c.id = r.connection_id
           WHERE r.id = $1 AND c.account_id = $2`,
          [runId, accountId],
        );
        const connectionId = owned.rows[0]?.connection_id as string | undefined;
        if (!connectionId) return 'absent';
        const connection = await lockConnection(query, connectionId);
        const run = await loadRun(query, runId, true);
        if (!connection || !run) return 'absent';
        // Um clique repetido ou concorrente com a aprovação vê aqui o estado já decidido.
        if (run.state !== 'draft' || run.seal !== connection.seal) return 'unavailable';
        if (run.draftExpiresAt === null || run.draftExpiresAt <= now) {
          await setState(query, runId, now, 'expired', null);
          return 'unavailable';
        }
        await setState(query, runId, now, 'rejected', 'user', { decision: 'rejected' });
        return 'rejected';
      }),
    ),

  listRuns: (accountId, page, now) =>
    use(async (query) => {
      const { values, cursor, limit } = listArgs(accountId, page, now);
      const { rows } = await query(
        `SELECT r.id, r.conversation_id, r.state, r.reason, r.mode, r.created_at
         FROM connection c JOIN agent_run r ON r.connection_id = c.id AND r.seal = c.seal
         WHERE c.account_id = $1 AND r.created_at > $2::timestamptz - c.retention_days * interval '1 day' ${cursor}
         ORDER BY r.created_at DESC, r.id DESC LIMIT ${limit}`,
        values,
      );
      const items = rows.map(
        (row): RunItem => ({
          id: row.id as string,
          conversationId: row.conversation_id as string,
          state: row.state as AgentRunState,
          reason: (row.reason as AgentRunReason | null) ?? null,
          mode: row.mode as RunItem['mode'],
          at: row.created_at as Date,
        }),
      );
      return paged(items, page, (item) => ({ at: item.at, id: item.id }));
    }),
});
