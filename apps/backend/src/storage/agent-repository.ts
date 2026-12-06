/** Armazenamento do agente: o serializador e a fila do executor; credenciais, configuração e registro nas fases seguintes. */
import { INTERRUPTED_MS, STALE_MS, type AgentStore } from './agent.js';
import { agentCredentials, agentSettings } from './agent-config-repository.js';
import { agentRecords } from './agent-records-repository.js';
import { agentGate } from './agent-gate-repository.js';
import type { Hooks } from './inbox.js';
import { lockDueRuns } from './inbox-agent-sql.js';
import { transaction, type Use } from './transaction.js';

export const agentStore = (use: Use, hooks: () => Hooks | undefined): AgentStore => ({
  gate: agentGate(use, hooks),
  credentials: agentCredentials(use),
  config: agentSettings(use),
  ...agentRecords(use),

  claimDue: (now, limit) =>
    use((query) =>
      transaction(query, async () => {
        const due = await lockDueRuns(query, now, limit);
        const ids: string[] = [];
        for (const { id, triggerAt } of due) {
          if (now.getTime() - triggerAt.getTime() > STALE_MS) {
            await query(
              `UPDATE agent_run SET state = 'ignored', reason = 'stale', updated_at = $2 WHERE id = $1`,
              [id, now],
            );
          } else {
            ids.push(id);
          }
        }
        return ids;
      }),
    ),

  recoverInterrupted: (now) =>
    use(async (query) => {
      const done = await query(
        `UPDATE agent_run SET state = 'failed', reason = 'interrupted', updated_at = $1
         WHERE state = 'calling' AND call_started_at <= $2`,
        [now, new Date(now.getTime() - INTERRUPTED_MS)],
      );
      return done.rowCount ?? 0;
    }),

  expireDrafts: (now) =>
    use(async (query) => {
      const done = await query(
        `UPDATE agent_run SET state = 'expired', reason = NULL, updated_at = $1
         WHERE state = 'draft' AND draft_expires_at <= $1`,
        [now],
      );
      return done.rowCount ?? 0;
    }),

  settle: (runId, outcome, now) =>
    use(async (query) => {
      await query(
        `UPDATE agent_run SET state = $2, reason = $3, updated_at = $4 WHERE id = $1 AND state = 'dispatching'`,
        [runId, outcome, outcome === 'failed' ? 'send_failed' : null, now],
      );
    }),
});
