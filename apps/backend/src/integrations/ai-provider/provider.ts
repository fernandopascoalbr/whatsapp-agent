// Contrato dos provedores (contracts/provider.md). Erros só carregam a classe, nunca corpo nem token.
import type { AiProvider as ProviderName, CallFailure } from '../../storage/index.js';
import type { Turn } from './context.js';

export const AI_PROVIDER = Symbol('ai-provider');

export const DEFAULT_MODELS: Record<ProviderName, string> = {
  anthropic: 'claude-sonnet-4-5',
  openai: 'gpt-4o-mini',
};

export const MAX_REPLY_TOKENS = 1024;

export type ProviderFailure = Exclude<CallFailure, 'interrupted'>;

/** A mensagem é constante: nada da resposta do provedor nem do token chega aqui. */
export class ProviderError extends Error {
  constructor(readonly reason: ProviderFailure) {
    super(`provider: ${reason}`);
    this.name = 'ProviderError';
  }
}

export interface CompleteRequest {
  token: string;
  model: string;
  system: string;
  turns: Turn[];
}

/** Um provedor concreto. `validate` resolve ou lança `ProviderError`; `complete` devolve o texto bruto. */
export interface ProviderAdapter {
  validate(token: string): Promise<void>;
  complete(request: CompleteRequest): Promise<string>;
}

/** O que o resto do backend enxerga: escolhe o adaptador pelo nome do provedor. */
export interface AiClient {
  validate(provider: ProviderName, token: string): Promise<void>;
  complete(provider: ProviderName, request: CompleteRequest): Promise<string>;
}

export interface ProviderUrls {
  anthropicBaseUrl?: string;
  openaiBaseUrl?: string;
}
