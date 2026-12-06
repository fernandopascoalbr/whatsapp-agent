/** Tipos do agente de IA (data-model da 006). Nenhum acesso ao banco aqui. */
import type { Page, Paged } from './inbox.js';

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

/** Versão vigente do aviso do agente (FR-014). */
export const AGENT_NOTICE_VERSION = 1;

/** Motivos de FR-005, na ordem em que a avaliação os confere (data-model). */
export const RULE_REASONS = [
  'group',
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
  'not_text',
  'owner_replied',
  'limit',
] as const satisfies readonly AgentRunReason[];

export type RuleReason = (typeof RULE_REASONS)[number];

export interface OwnerMessage {
  /** Chave de envio da mensagem; a da própria execução não conta como resposta alheia. */
  sendKey: string | null;
}

/**
 * Instantâneo lido sob a trava da conexão (plan, "Serializador"): tudo que a avaliação de FR-005
 * precisa, sem consultar nada fora dele.
 */
export interface RuleSnapshot {
  runId: string;
  now: Date;
  /** Sem linha de agente: desligado. */
  agent: {
    enabled: boolean;
    pausedReason: AgentPausedReason | null;
    /** Aceite vigente do agente e coleta da 005 vigente. */
    accepted: boolean;
    /** Token do provedor escolhido gravado. */
    hasToken: boolean;
    activeFrom: Date | null;
    timezone: string;
    windows: unknown;
  } | null;
  accountActive: boolean;
  linkState: string | null;
  connectionSeal: number;
  runSeal: number;
  conversationKind: 'direct' | 'group';
  manual: boolean;
  trigger: { at: Date; kind: string; origin: string };
  /** Mensagens da dona na conversa depois do gatilho. */
  ownerMessagesAfter: OwnerMessage[];
  /** Chamadas iniciadas na última hora; `null` quando o teto não se confere (checagens 2 e 3). */
  counts: { conversation: number; connection: number } | null;
}

export const LIMIT_PER_CONVERSATION = 6;
export const LIMIT_PER_CONNECTION = 30;

/** Dados de que o executor precisa para chamar o provedor. */
export interface CallStart {
  outcome: 'call';
  ruleVersion: number;
  accountId: string;
  connectionId: string;
  conversationId: string;
  triggerMessageId: string;
  provider: AiProvider;
  model: string | null;
  prompt: string | null;
  mode: AgentMode;
}

export type BeginCallResult = CallStart | { outcome: 'ignored'; reason: RuleReason } | { outcome: 'absent' };

export type CallFailure = 'auth' | 'quota' | 'timeout' | 'unavailable' | 'invalid_response' | 'interrupted';

export type CallOutcome = { ok: true; text: string } | { ok: false; reason: CallFailure };

export type FinishCallResult =
  | { outcome: 'draft'; expiresAt: Date }
  /** Modo automático: segue a `beginDispatch` com o texto. */
  | { outcome: 'proceed'; text: string }
  | { outcome: 'cancelled'; reason: RuleReason | 'rule_changed' }
  | { outcome: 'failed'; reason: CallFailure | 'empty' | 'too_long' }
  | { outcome: 'absent' };

export interface DispatchStart {
  outcome: 'dispatch';
  runId: string;
  text: string;
  /** `agent` sem edição; `platform` com texto editado pela pessoa. */
  origin: 'agent' | 'platform';
  accountId: string;
  connectionId: string;
  conversationId: string;
}

export type BeginDispatchResult =
  | DispatchStart
  | { outcome: 'cancelled'; reason: RuleReason | 'rule_changed' }
  | { outcome: 'obsolete' }
  | { outcome: 'expired' }
  /** Texto inválido (fora de 1 a 4.096) ou execução fora de `calling`/`draft` (já despachada, rejeitada...). */
  | { outcome: 'refused' }
  | { outcome: 'absent' };

/** As três checagens de FR-006, cada uma em transação própria (plan, "Serializador"). */
export interface AgentGate {
  beginCall(runId: string, now: Date): Promise<BeginCallResult>;
  finishCall(runId: string, result: CallOutcome, now: Date): Promise<FinishCallResult>;
  /** `accountId` presente: execução de outra conta é `absent`, antes de qualquer mudança. */
  beginDispatch(runId: string, now: Date, edited?: string, accountId?: string): Promise<BeginDispatchResult>;
}

/** Gatilho velho demais (mais de 10 min) não é respondido (FR-007). */
export const STALE_MS = 10 * 60_000;
/** `calling` há mais que isto no reinício: o processo caiu no meio da chamada. */
export const INTERRUPTED_MS = 60_000;

/** Credencial gravada: o segredo cifrado nunca sai do armazenamento além do que a cifra abre. */
export interface StoredCredential {
  provider: AiProvider;
  mask: string;
  secret: Buffer;
}

export interface AgentCredentialStore {
  list(accountId: string): Promise<StoredCredential[]>;
  find(accountId: string, provider: AiProvider): Promise<Buffer | undefined>;
  /** Substitui o anterior na mesma transação. `false`: o acesso de quem pede não vale mais. */
  save(
    accountId: string,
    provider: AiProvider,
    secret: Buffer,
    mask: string,
    access: Buffer,
    now: Date,
  ): Promise<boolean>;
  /** Remover o do provedor ativo desliga o agente e torna os rascunhos obsoletos. */
  remove(accountId: string, provider: AiProvider, access: Buffer, now: Date): Promise<boolean>;
  /** Token ilegível: pausa os agentes da conta que usam o provedor (`token_unreadable`). */
  markUnreadable(accountId: string, provider: AiProvider, now: Date): Promise<void>;
}

export interface AgentSettings {
  /** Sem linha de agente: ainda desligado e sem aceite. */
  config: AgentConfig | null;
  /** Coleta da 005 vigente. */
  collecting: boolean;
  /** Provedores com token gravado. */
  tokens: AiProvider[];
  pendingCount: number;
}

export interface ConfigInput {
  enabled: boolean;
  provider: AiProvider;
  model: string | null;
  mode: AgentMode;
  prompt: string | null;
  timezone: string;
  windows: WindowRange[][];
}

export type ConfigResult = 'saved' | 'not_ready' | 'denied';

export interface AgentSettingsStore {
  settings(accountId: string): Promise<AgentSettings>;
  /** Valida o que depende do banco (token, aceite, coleta) sob a trava da conexão e grava. */
  save(accountId: string, input: ConfigInput, access: Buffer, now: Date): Promise<ConfigResult>;
  accept(accountId: string, access: Buffer, now: Date): Promise<boolean>;
  /** Limpa a pausa se o token do provedor está gravado; grava o marco de ativação. */
  resume(accountId: string, access: Buffer, now: Date): Promise<ConfigResult>;
}

/** Rascunho pendente de aprovação (sem nada além do necessário para a tela). */
export interface DraftItem {
  id: string;
  conversationId: string;
  text: string;
  createdAt: Date;
  expiresAt: Date;
}

/** Linha do registro: resultado por gatilho, nunca com texto (FR-016). */
export interface RunItem {
  id: string;
  conversationId: string;
  state: AgentRunState;
  reason: AgentRunReason | null;
  mode: AgentMode;
  at: Date;
}

export type ManualResult = 'saved' | 'absent' | 'denied';
export type RejectResult = 'rejected' | 'unavailable' | 'absent' | 'denied';

export interface AgentStore {
  readonly gate: AgentGate;
  readonly credentials: AgentCredentialStore;
  readonly config: AgentSettingsStore;
  /**
   * Execuções vencidas, reivindicadas com `FOR UPDATE SKIP LOCKED` (dois executores nunca pegam a mesma);
   * as de gatilho com mais de 10 min viram `ignored` (`stale`) aqui e não voltam. O estado das demais não muda.
   */
  claimDue(now: Date, limit: number): Promise<string[]>;
  /** `calling` há mais de 60 s vira `failed` (`interrupted`) e continua contando nos tetos. */
  recoverInterrupted(now: Date): Promise<number>;
  /** Rascunhos com 24 h ou mais viram `expired`. */
  expireDrafts(now: Date): Promise<number>;
  /**
   * Marca (`manual`) ou desmarca o contato de conversa individual da conexão, por número, e muda a regra
   * na mesma transação. Idempotente. Contato inexistente, de grupo ou de outra conta: `absent`.
   */
  setManual(accountId: string, contactId: string, manual: boolean, access: Buffer, now: Date): Promise<ManualResult>;
  /** Rascunhos `draft` vigentes da conexão (selo vigente, não vencidos), dos mais novos. */
  listDrafts(accountId: string, page: Page, now: Date): Promise<Paged<DraftItem>>;
  /** `draft` vira `rejected`; qualquer outro estado: `unavailable`; execução alheia ou inexistente: `absent`. */
  reject(accountId: string, runId: string, access: Buffer, now: Date): Promise<RejectResult>;
  /** Registro das execuções do selo vigente, das mais novas. */
  listRuns(accountId: string, page: Page, now: Date): Promise<Paged<RunItem>>;
  /** Fim do envio: `dispatching` vira `sent` ou `failed` (`send_failed`). */
  settle(runId: string, outcome: 'sent' | 'failed', now: Date): Promise<void>;
}
