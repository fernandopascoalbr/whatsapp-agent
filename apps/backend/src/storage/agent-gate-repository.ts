/**
 * Serializador das três checagens de FR-006 (plan, "Serializador"; research R2 e R3). Cada função é
 * uma transação própria que trava a conta (`FOR SHARE`) e a conexão (`FOR UPDATE`), a ordem da coleta
 * da 005. A chamada ao provedor nunca segura trava: o contador `rule_version` acusa a mudança do
 * intervalo.
 */
import type {
  AgentGate,
  AgentRun,
  RuleReason,
  RuleSnapshot,
} from './agent.js';
import { evaluate } from './agent-rules.js';
import {
  countCalls,
  isManual,
  loadAgent,
  loadRun,
  lockConnection,
  pauseForAuth,
  setState,
  startCall,
  startDispatch,
  type AgentFacts,
  type ConnectionFacts,
} from './agent-sql.js';
import type { Hooks } from './inbox.js';
import { ownerMessagesAfter, triggerFacts, type TriggerFacts } from './inbox-agent-sql.js';
import type { Query } from './migrations/index.js';
import { transaction, type Use } from './transaction.js';

const HOUR = 3_600_000;
export const DRAFT_TTL_MS = 24 * HOUR;
export const MAX_TEXT = 4096;

/** Motivos que tornam um rascunho pendente obsoleto (FR-021); os demais o cancelam. */
const OBSOLETING: readonly RuleReason[] = ['off', 'paused', 'no_accept', 'no_token', 'owner_replied'];

interface Locked {
  run: AgentRun;
  connection: ConnectionFacts;
  agent: AgentFacts | undefined;
  trigger: TriggerFacts;
  snapshot: RuleSnapshot;
}

/** Trava (conta, conexão), relê a execução já travada e monta o instantâneo sob a trava. */
async function lockAndRead(
  query: Query,
  runId: string,
  now: Date,
  withLimits: boolean,
): Promise<Locked | undefined> {
  const early = await loadRun(query, runId);
  if (!early) return undefined;
  const connection = await lockConnection(query, early.connectionId);
  if (!connection) return undefined;
  const run = await loadRun(query, runId, true);
  if (!run) return undefined;
  const facts = await read(query, run, connection, now, withLimits);
  return facts ? { run, connection, ...facts } : undefined;
}

async function read(
  query: Query,
  run: AgentRun,
  connection: ConnectionFacts,
  now: Date,
  withLimits: boolean,
): Promise<Pick<Locked, 'agent' | 'trigger' | 'snapshot'> | undefined> {
  const agent = await loadAgent(query, run.connectionId, connection.accountId, connection.collecting);
  const trigger = await triggerFacts(query, run.triggerMessageId);
  if (!trigger) return undefined;
  const manual = trigger.number ? await isManual(query, run.connectionId, trigger.number) : false;
  const after = await ownerMessagesAfter(query, trigger.conversationId, trigger.at);
  const counts = withLimits
    ? await countCalls(query, run.connectionId, run.conversationId, new Date(now.getTime() - HOUR))
    : null;
  const snapshot: RuleSnapshot = {
    runId: run.id,
    now,
    agent: agent
      ? {
          enabled: agent.enabled,
          pausedReason: agent.pausedReason,
          accepted: agent.accepted,
          hasToken: agent.hasToken,
          activeFrom: agent.activeFrom,
          timezone: agent.timezone,
          windows: agent.windows,
        }
      : null,
    accountActive: connection.accountActive,
    linkState: connection.linkState,
    connectionSeal: connection.seal,
    runSeal: run.seal,
    conversationKind: trigger.conversationKind,
    manual,
    // Imagem com legenda é gatilho de texto (FR-007): só a legenda conta.
    trigger: {
      at: trigger.at,
      kind: trigger.kind === 'image' && (trigger.text ?? '') !== '' ? 'text' : trigger.kind,
      origin: trigger.origin,
    },
    ownerMessagesAfter: after,
    counts,
  };
  return { agent, trigger, snapshot };
}

export const agentGate = (use: Use, hooks: () => Hooks | undefined): AgentGate => ({
  beginCall: (runId, now) =>
    use((query) =>
      transaction(query, async () => {
        const first = await loadRun(query, runId);
        if (!first || first.state !== 'waiting') return { outcome: 'absent' };
        const locked = await lockAndRead(query, runId, now, true);
        if (!locked || locked.run.state !== 'waiting') return { outcome: 'absent' };
        await hooks()?.at('agent:call:locked');
        const { run, agent, snapshot, trigger } = locked;
        const verdict = evaluate(snapshot);
        if (!verdict.ok || !agent || !agent.provider) {
          const reason: RuleReason = verdict.ok ? 'no_token' : verdict.reason;
          await setState(query, runId, now, 'ignored', reason);
          await hooks()?.at('agent:call:commit');
          return { outcome: 'ignored', reason };
        }
        await startCall(query, runId, now, agent.ruleVersion);
        await hooks()?.at('agent:call:commit');
        return {
          outcome: 'call',
          ruleVersion: agent.ruleVersion,
          accountId: locked.connection.accountId as string,
          connectionId: run.connectionId,
          conversationId: trigger.conversationId,
          triggerMessageId: run.triggerMessageId,
          provider: agent.provider,
          model: agent.model,
          prompt: agent.prompt,
          mode: run.mode,
        };
      }),
    ),

  finishCall: (runId, result, now) =>
    use((query) =>
      transaction(query, async () => {
        const first = await loadRun(query, runId);
        if (!first || first.state !== 'calling') return { outcome: 'absent' };
        const locked = await lockAndRead(query, runId, now, false);
        if (!locked || locked.run.state !== 'calling') return { outcome: 'absent' };
        await hooks()?.at('agent:finish:locked');
        const { run, agent, snapshot } = locked;
        if (!result.ok) {
          // Token recusado: pausa o agente, na mesma transação e sob a mesma trava (FR-009). Se a regra
          // mudou durante a chamada (token trocado), a recusa é do token antigo e não pausa.
          if (result.reason === 'auth' && agent && agent.ruleVersion === run.ruleVersionAtCall) {
            await pauseForAuth(query, run.connectionId, now);
          }
          await setState(query, runId, now, 'failed', result.reason);
          await hooks()?.at('agent:finish:commit');
          return { outcome: 'failed', reason: result.reason };
        }
        const verdict = evaluate(snapshot);
        const changed = !agent || agent.ruleVersion !== run.ruleVersionAtCall;
        if (!verdict.ok || changed) {
          const reason: RuleReason | 'rule_changed' = verdict.ok ? 'rule_changed' : verdict.reason;
          await setState(query, runId, now, 'cancelled', reason);
          await hooks()?.at('agent:finish:commit');
          return { outcome: 'cancelled', reason };
        }
        const text = result.text;
        const invalid = text.trim() === '' ? 'empty' : text.length > MAX_TEXT ? 'too_long' : undefined;
        if (invalid) {
          await setState(query, runId, now, 'failed', invalid);
          await hooks()?.at('agent:finish:commit');
          return { outcome: 'failed', reason: invalid };
        }
        if (run.mode === 'automatic') {
          // O texto fica na execução; o estado segue `calling` até a decisão de despachar.
          await setState(query, runId, now, 'calling', null, { draftText: text });
          await hooks()?.at('agent:finish:commit');
          return { outcome: 'proceed', text };
        }
        const expiresAt = new Date(now.getTime() + DRAFT_TTL_MS);
        await setState(query, runId, now, 'draft', null, { draftText: text, draftExpiresAt: expiresAt });
        await hooks()?.at('agent:finish:commit');
        return { outcome: 'draft', expiresAt };
      }),
    ),

  beginDispatch: (runId, now, edited, accountId) =>
    use((query) =>
      transaction(query, async () => {
        const first = await loadRun(query, runId);
        if (!first) return { outcome: 'absent' };
        if (first.state !== 'calling' && first.state !== 'draft') return { outcome: 'refused' };
        const locked = await lockAndRead(query, runId, now, false);
        if (!locked) return { outcome: 'absent' };
        await hooks()?.at('agent:dispatch:locked');
        const { run, agent, snapshot, connection } = locked;
        if (accountId !== undefined && connection.accountId !== accountId) return { outcome: 'absent' };
        // A segunda aprovação em paralelo espera a trava e vê `dispatching` aqui.
        if (run.state !== 'calling' && run.state !== 'draft') return { outcome: 'refused' };
        const draft = run.state === 'draft';
        if (draft && (run.draftExpiresAt === null || run.draftExpiresAt <= now)) {
          await setState(query, runId, now, 'expired', null);
          await hooks()?.at('agent:dispatch:commit');
          return { outcome: 'expired' };
        }
        const verdict = evaluate(snapshot);
        if (!verdict.ok) {
          if (draft && OBSOLETING.includes(verdict.reason)) {
            await setState(query, runId, now, 'obsolete', verdict.reason);
            await hooks()?.at('agent:dispatch:commit');
            return { outcome: 'obsolete' };
          }
          await setState(query, runId, now, 'cancelled', verdict.reason);
          await hooks()?.at('agent:dispatch:commit');
          return { outcome: 'cancelled', reason: verdict.reason };
        }
        if (!draft && (!agent || agent.ruleVersion !== run.ruleVersionAtCall)) {
          await setState(query, runId, now, 'cancelled', 'rule_changed');
          await hooks()?.at('agent:dispatch:commit');
          return { outcome: 'cancelled', reason: 'rule_changed' };
        }
        const changedText = draft && edited !== undefined && edited !== run.draftText;
        const text = changedText ? (edited as string) : run.draftText;
        if (text === null || text.trim() === '' || text.length > MAX_TEXT) return { outcome: 'refused' };
        const decision = draft ? (changedText ? 'approved_edited' : 'approved') : null;
        // Ponto sem volta: depois deste COMMIT nenhuma mudança cancela o envio (US2.3b).
        await startDispatch(query, runId, now, text, decision);
        await hooks()?.at('agent:dispatch:commit');
        return {
          outcome: 'dispatch',
          runId,
          text,
          origin: changedText ? 'platform' : 'agent',
          accountId: connection.accountId as string,
          connectionId: run.connectionId,
          conversationId: run.conversationId,
        };
      }),
    ),
});
