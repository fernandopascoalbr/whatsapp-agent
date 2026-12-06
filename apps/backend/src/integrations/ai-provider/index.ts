import { anthropicAdapter } from './anthropic.js';
import type { HttpDeps } from './http.js';
import { openaiAdapter } from './openai.js';
import type { AiClient, ProviderUrls } from './provider.js';

export { buildContext, type ContextMessage, type ProviderContext, type Turn } from './context.js';
export { DEFAULT_PROMPT, MAX_PROMPT_LENGTH, systemPrompt } from './default-prompt.js';
export {
  AI_PROVIDER,
  type AiClient,
  type CompleteRequest,
  DEFAULT_MODELS,
  ProviderError,
  type ProviderAdapter,
  type ProviderFailure,
  type ProviderUrls,
} from './provider.js';

/** Endereços fixos no código; as variáveis opcionais só existem para testes e `test:environment`. */
export function createAiProvider(urls: ProviderUrls = {}, deps: HttpDeps = {}): AiClient {
  const adapters = {
    anthropic: anthropicAdapter(urls.anthropicBaseUrl, deps),
    openai: openaiAdapter(urls.openaiBaseUrl, deps),
  };
  return {
    validate: (provider, token) => adapters[provider].validate(token),
    complete: (provider, request) => adapters[provider].complete(request),
  };
}
