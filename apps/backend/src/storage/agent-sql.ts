/** Único lugar com `FROM agent`, `agent_run`, `ai_credential` e `contact_mark` do serializador. */
import { randomUUID } from 'node:crypto';
import { AGENT_NOTICE_VERSION, type AgentRun, type AgentRunReason, type AgentRunState } from './agent.js';
import { CURRENT_ACCEPT_VERSION } from './inbox.js';
import type { Query } from './migrations/index.js';

export interface ConnectionFacts {
  accountId: string | null;
  accountActive: boolean;
  linkState: string | null;
  seal: number;
  /** Coleta da 005 vigente (aceite e marco de coleta). */
  collecting: boolean;
}

export interface AgentFacts {
  enabled: boolean;
  pausedReason: 'auth' | 'token_unreadable' | null;
  provider: 'anthropic' | 'openai' | null;
  model: string | null;
  mode: 'approval' | 'automatic';
  prompt: string | null;
  timezone: string;
  windows: unknown;
  accepted: boolean;
  hasToken: boolean;
  activeFrom: Date | null;
  ruleVersion: number;
}

const RUN_COLUMNS = `id, connection_id, conversation_id, trigger_message_id, seal, state, reason, mode, due_at,
  call_started_at, rule_version_at_call, draft_text, draft_expires_at, decision, created_at, updated_at`;

const toRun = (row: Record<string, unknown>): AgentRun => ({
  id: row.id as string,
  connectionId: row.connection_id as string,
  conversationId: row.conversation_id as string,
  triggerMessageId: row.trigger_message_id as string,
  seal: row.seal as number,
  state: row.state as AgentRunState,
  reason: (row.reason as AgentRunReason | null) ?? null,
  mode: row.mode as 'approval' | 'automatic',
  dueAt: row.due_at as Date,
  callStartedAt: (row.call_started_at as Date | null) ?? null,
  ruleVersionAtCall: (row.rule_version_at_call as number | null) ?? null,
  draftText: (row.draft_text as string | null) ?? null,
  draftExpiresAt: (row.draft_expires_at as Date | null) ?? null,
  decision: (row.decision as AgentRun['decision']) ?? null,
  createdAt: row.created_at as Date,
  updatedAt: row.updated_at as Date,
});

export async function loadRun(query: Query, runId: string, lock = false): Promise<AgentRun | undefined> {
  const { rows } = await query(
    `SELECT ${RUN_COLUMNS} FROM agent_run WHERE id = $1${lock ? ' FOR UPDATE' : ''}`,
    [runId],
  );
  return rows[0] ? toRun(rows[0]) : undefined;
}

/**
 * Trava de toda decisão e de toda mudança de regra, na ordem da coleta da 005: a conta (`FOR SHARE`),
 * depois a linha da conexão (`FOR UPDATE`). Devolve o que as duas travadas mostram.
 */
export async function lockConnection(query: Query, connectionId: string): Promise<ConnectionFacts | undefined> {
  const owner = await query('SELECT account_id FROM connection WHERE id = $1', [connectionId]);
  if (owner.rows.length === 0) return undefined;
  const accountId = (owner.rows[0]?.account_id as string | null) ?? null;
  let accountActive = false;
  if (accountId) {
    const account = await query('SELECT active FROM account WHERE id = $1 FOR SHARE', [accountId]);
    accountActive = account.rows[0]?.active === true;
  }
  const { rows } = await query(
    `SELECT link_state, seal, accepted_version, collect_from FROM connection
     WHERE id = $1 AND account_id IS NOT DISTINCT FROM $2::uuid FOR UPDATE`,
    [connectionId, accountId],
  );
  const row = rows[0];
  if (!row) return undefined;
  return {
    accountId,
    accountActive,
    linkState: (row.link_state as string | null) ?? null,
    seal: row.seal as number,
    collecting: row.accepted_version === CURRENT_ACCEPT_VERSION && row.collect_from !== null,
  };
}

/** Mudança de regra confirmada: toda função que a causa chama isto na mesma transação da trava. */
export async function bumpRuleVersion(query: Query, connectionId: string): Promise<void> {
  await query('UPDATE agent SET rule_version = rule_version + 1 WHERE connection_id = $1', [connectionId]);
}

export async function loadAgent(
  query: Query,
  connectionId: string,
  accountId: string | null,
  collecting: boolean,
): Promise<AgentFacts | undefined> {
  const { rows } = await query(
    `SELECT a.enabled, a.paused_reason, a.provider, a.model, a.mode, a.prompt, a.timezone, a.windows,
       a.accepted_version, a.active_from, a.rule_version,
       EXISTS (SELECT 1 FROM ai_credential c WHERE c.account_id = $2::uuid AND c.provider = a.provider)
         AS has_token
     FROM agent a WHERE a.connection_id = $1`,
    [connectionId, accountId],
  );
  const row = rows[0];
  if (!row) return undefined;
  return {
    enabled: row.enabled as boolean,
    pausedReason: (row.paused_reason as AgentFacts['pausedReason']) ?? null,
    provider: (row.provider as AgentFacts['provider']) ?? null,
    model: (row.model as string | null) ?? null,
    mode: row.mode as AgentFacts['mode'],
    prompt: (row.prompt as string | null) ?? null,
    timezone: row.timezone as string,
    windows: row.windows,
    accepted: collecting && row.accepted_version === AGENT_NOTICE_VERSION,
    hasToken: row.has_token === true,
    activeFrom: (row.active_from as Date | null) ?? null,
    ruleVersion: row.rule_version as number,
  };
}

export async function isManual(query: Query, connectionId: string, number: string): Promise<boolean> {
  const { rows } = await query('SELECT 1 FROM contact_mark WHERE connection_id = $1 AND number = $2', [
    connectionId,
    number,
  ]);
  return rows.length > 0;
}

/** Chamadas iniciadas desde `since`, por conversa e por conexão (R3); a execução em curso não conta. */
export async function countCalls(
  query: Query,
  connectionId: string,
  conversationId: string,
  since: Date,
): Promise<{ conversation: number; connection: number }> {
  const { rows } = await query(
    `SELECT count(*) FILTER (WHERE conversation_id = $2)::int AS conversation, count(*)::int AS connection
     FROM agent_run WHERE connection_id = $1 AND call_started_at >= $3`,
    [connectionId, conversationId, since],
  );
  return {
    conversation: Number(rows[0]?.conversation ?? 0),
    connection: Number(rows[0]?.connection ?? 0),
  };
}

export async function setState(
  query: Query,
  runId: string,
  now: Date,
  state: AgentRunState,
  reason: AgentRunReason | null,
  extra: { draftText?: string; draftExpiresAt?: Date; decision?: string } = {},
): Promise<void> {
  await query(
    `UPDATE agent_run SET state = $2, reason = $3, updated_at = $4,
       draft_text = COALESCE($5, draft_text), draft_expires_at = COALESCE($6, draft_expires_at),
       decision = COALESCE($7, decision)
     WHERE id = $1`,
    [runId, state, reason, now, extra.draftText ?? null, extra.draftExpiresAt ?? null, extra.decision ?? null],
  );
}

export async function startCall(query: Query, runId: string, now: Date, ruleVersion: number): Promise<void> {
  await query(
    `UPDATE agent_run SET state = 'calling', reason = NULL, call_started_at = $2,
       rule_version_at_call = $3, updated_at = $2 WHERE id = $1`,
    [runId, now, ruleVersion],
  );
}

export async function startDispatch(
  query: Query,
  runId: string,
  now: Date,
  text: string,
  decision: string | null,
): Promise<void> {
  await query(
    `UPDATE agent_run SET state = 'dispatching', reason = NULL, draft_text = $3,
       decision = COALESCE($4, decision), updated_at = $2 WHERE id = $1`,
    [runId, now, text, decision],
  );
}

/** Espera entre a última mensagem do contato e a avaliação (FR-007). */
export const TRIGGER_DELAY_MS = 10_000;

/**
 * Gatilho (FR-007): upsert da execução `waiting` da conversa, com o gatilho na última mensagem e o prazo
 * empurrado. Sem agente `enabled` na conexão, nada acontece. Chamada na transação travada da coleta.
 */
export async function scheduleTrigger(
  query: Query,
  connectionId: string,
  seal: number,
  conversationId: string,
  messageId: string,
  now: Date,
): Promise<void> {
  await query(
    `INSERT INTO agent_run (id, connection_id, conversation_id, trigger_message_id, seal, state, mode,
       due_at, created_at, updated_at)
     SELECT $1, $2, $3, $4, $5, 'waiting', a.mode, $6, $7, $7 FROM agent a
     WHERE a.connection_id = $2 AND a.enabled
     ON CONFLICT (conversation_id) WHERE state = 'waiting' DO UPDATE
       SET trigger_message_id = EXCLUDED.trigger_message_id, due_at = EXCLUDED.due_at,
         mode = EXCLUDED.mode, updated_at = EXCLUDED.updated_at`,
    [randomUUID(), connectionId, conversationId, messageId, seal, new Date(now.getTime() + TRIGGER_DELAY_MS), now],
  );
}

/** Rascunhos pendentes da conversa ficam obsoletos (FR-021, FR-022). */
export async function obsoleteDrafts(
  query: Query,
  conversationId: string,
  now: Date,
  reason: AgentRunReason,
): Promise<void> {
  await query(
    `UPDATE agent_run SET state = 'obsolete', reason = $3, updated_at = $2
     WHERE conversation_id = $1 AND state = 'draft'`,
    [conversationId, now, reason],
  );
}

/** A dona respondeu por fora do agente: rascunho obsoleto e execução `waiting` cancelada (FR-022). */
export async function ownerTookOver(query: Query, conversationId: string, now: Date): Promise<void> {
  await obsoleteDrafts(query, conversationId, now, 'owner_replied');
  await query(
    `UPDATE agent_run SET state = 'cancelled', reason = 'owner_replied', updated_at = $2
     WHERE conversation_id = $1 AND state = 'waiting'`,
    [conversationId, now],
  );
}

/**
 * Mudança de regra que invalida tudo o que está pendente na conexão (desligar, pausar, trocar de
 * provedor, remover token, perder aceite): rascunhos obsoletos. Na transação que trava a conexão.
 */
export async function obsoleteConnectionDrafts(
  query: Query,
  connectionId: string,
  now: Date,
  reason: AgentRunReason,
): Promise<void> {
  await query(
    `UPDATE agent_run SET state = 'obsolete', reason = $3, updated_at = $2
     WHERE connection_id = $1 AND state = 'draft'`,
    [connectionId, now, reason],
  );
}

/** Pausa por token recusado (FR-009): na transação que travou a conexão. */
export async function pauseForAuth(query: Query, connectionId: string, now: Date): Promise<void> {
  await query(
    `UPDATE agent SET paused_reason = 'auth', updated_at = $2
     WHERE connection_id = $1 AND paused_reason IS NULL`,
    [connectionId, now],
  );
  await bumpRuleVersion(query, connectionId);
  await obsoleteConnectionDrafts(query, connectionId, now, 'paused');
}

/**
 * Redefinição da senha por outra pessoa (FR-003): apaga os tokens da conta e desliga o agente das
 * conexões dela, na transação da senha e da selagem, com a conexão já travada.
 */
export async function resetAgentAccess(
  query: Query,
  accountId: string,
  now: Date,
  hooks?: { at(point: string): Promise<void> | void },
): Promise<void> {
  await query('DELETE FROM ai_credential WHERE account_id = $1', [accountId]);
  await hooks?.at('reset:credentials-deleted');
  const { rows } = await query(
    `UPDATE agent SET enabled = false, updated_at = $2
     WHERE connection_id IN (SELECT id FROM connection WHERE account_id = $1) RETURNING connection_id`,
    [accountId, now],
  );
  for (const row of rows) {
    const id = row.connection_id as string;
    await bumpRuleVersion(query, id);
    await obsoleteConnectionDrafts(query, id, now, 'off');
  }
  await hooks?.at('reset:agent-disabled');
}
