/** Tipos do agente de IA (data-model da 006). Nenhum acesso ao banco aqui. */
export type AiProvider = 'anthropic' | 'openai';
export type AgentMode = 'approval' | 'automatic';
export type AgentPausedReason = 'auth' | 'token_unreadable';

export type AgentRunState =
  | 'waiting'
  | 'calling'
  | 'draft'
  | 'dispatching'
  | 'sent'
  | 'failed'
  | 'ignored'
  | 'cancelled'
  | 'rejected'
  | 'expired'
  | 'obsolete';

export type AgentRunReason =
  | 'group'
  | 'manual'
  | 'off'
  | 'paused'
  | 'no_accept'
  | 'no_token'
  | 'account_disabled'
  | 'not_linked'
  | 'sealed'
  | 'out_of_window'
  | 'before_activation'
  | 'not_text'
  | 'owner_replied'
  | 'limit'
  | 'stale'
  | 'rule_changed'
  | 'empty'
  | 'too_long'
  | 'auth'
  | 'quota'
  | 'timeout'
  | 'unavailable'
  | 'invalid_response'
  | 'interrupted'
  | 'send_failed'
  | 'replaced'
  | 'user';

export type AgentDecision = 'approved' | 'approved_edited' | 'rejected';

/** Faixa de horário em minutos desde a meia-noite (início inclusivo, fim exclusivo). */
export interface WindowRange {
  start: number;
  end: number;
}

export interface AgentConfig {
  connectionId: string;
  enabled: boolean;
  pausedReason: AgentPausedReason | null;
  provider: AiProvider | null;
  model: string | null;
  mode: AgentMode;
  prompt: string | null;
  timezone: string;
  /** Sete dias (domingo a sábado), até 3 faixas cada. */
  windows: WindowRange[][];
  acceptedVersion: number | null;
  acceptedAt: Date | null;
  activeFrom: Date | null;
  ruleVersion: number;
  updatedAt: Date;
}

export interface AgentRun {
  id: string;
  connectionId: string;
  conversationId: string;
  triggerMessageId: string;
  seal: number;
  state: AgentRunState;
  reason: AgentRunReason | null;
  mode: AgentMode;
  dueAt: Date;
  callStartedAt: Date | null;
  ruleVersionAtCall: number | null;
  draftText: string | null;
  draftExpiresAt: Date | null;
  decision: AgentDecision | null;
  createdAt: Date;
  updatedAt: Date;
}
