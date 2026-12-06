import { authorized } from '../../shared/api';
import { type Page, PAGE_SIZE } from '../../shared/paging';

export const PROVIDERS = ['anthropic', 'openai'] as const;
export type Provider = (typeof PROVIDERS)[number];
export const MODES = ['approval', 'automatic'] as const;
export type Mode = (typeof MODES)[number];
export const PROMPT_MAX = 4000;
export const TOKEN_MIN = 8;
export const TOKEN_MAX = 512;
export const DAY_MINUTES = 1440;
export const MAX_RANGES = 3;
export const DRAFT_MAX = 4096;
/** Prazo total da aprovação (o envio pela integração pode levar até 20 s por tentativa). */
const APPROVE_TIMEOUT_MS = 39_000;

export interface Range {
  start: number;
  end: number;
}

export interface AgentOverview {
  noticeVersion: number;
  accepted: boolean;
  enabled: boolean;
  pausedReason: 'auth' | 'token_unreadable' | null;
  provider: Provider | null;
  model: string | null;
  mode: Mode;
  prompt: string | null;
  usingDefaultPrompt: boolean;
  timezone: string;
  windows: Range[][];
  defaults: { model: Record<Provider, string> };
  pendingCount: number;
}

export interface CredentialItem {
  provider: Provider;
  mask: string;
  state: 'ok' | 'unreadable';
}

export interface Credentials {
  available: boolean;
  items: CredentialItem[];
}

export interface AgentSave {
  enabled: boolean;
  provider: Provider;
  model: string | null;
  mode: Mode;
  prompt: string | null;
  timezone: string;
  windows: Range[][];
}

/** Prazo da validação do token no provedor (a chamada ao provedor pode demorar). */
const TOKEN_TIMEOUT_MS = 30_000;

export const fetchAgent = (account: string) =>
  authorized('/api/agent', { account }) as Promise<AgentOverview>;

export const saveAgent = (account: string, body: AgentSave) =>
  authorized('/api/agent', { account, method: 'PUT', body });

export const acceptAgent = (account: string, version: number) =>
  authorized('/api/agent/accept', { account, method: 'POST', body: { version } });

export const resumeAgent = (account: string) =>
  authorized('/api/agent/resume', { account, method: 'POST' });

export const fetchCredentials = (account: string) =>
  authorized('/api/agent/credentials', { account }) as Promise<Credentials>;

export const putCredential = (account: string, provider: Provider, token: string) =>
  authorized(`/api/agent/credentials/${provider}`, {
    account,
    method: 'PUT',
    body: { token },
    timeoutMs: TOKEN_TIMEOUT_MS,
  });

export const deleteCredential = (account: string, provider: Provider) =>
  authorized(`/api/agent/credentials/${provider}`, { account, method: 'DELETE' });

export interface DraftItem {
  id: string;
  conversationId: string;
  text: string;
  createdAt: string;
  expiresAt: string;
}

export interface RunItem {
  id: string;
  conversationId: string;
  state: string;
  reason: string | null;
  mode: Mode;
  at: string;
}

const paged = (before?: string) => {
  const params = new URLSearchParams({ limit: String(PAGE_SIZE) });
  if (before) params.set('before', before);
  return params.toString();
};

export const fetchDrafts = (account: string, before?: string) =>
  authorized(`/api/agent/drafts?${paged(before)}`, { account }) as Promise<Page<DraftItem>>;

export const approveDraft = (account: string, id: string, text?: string) =>
  authorized(`/api/agent/drafts/${encodeURIComponent(id)}/approve`, {
    account,
    method: 'POST',
    body: text === undefined ? {} : { text },
    timeoutMs: APPROVE_TIMEOUT_MS,
  });

export const rejectDraft = (account: string, id: string) =>
  authorized(`/api/agent/drafts/${encodeURIComponent(id)}/reject`, { account, method: 'POST' });

export const fetchRuns = (account: string, before?: string) =>
  authorized(`/api/agent/runs?${paged(before)}`, { account }) as Promise<Page<RunItem>>;
