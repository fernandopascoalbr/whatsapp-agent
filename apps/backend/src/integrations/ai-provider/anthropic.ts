import { callProvider, type HttpDeps } from './http.js';
import { MAX_REPLY_TOKENS, ProviderError, type CompleteRequest, type ProviderAdapter } from './provider.js';

export const ANTHROPIC_BASE_URL = 'https://api.anthropic.com';

export function anthropicAdapter(baseUrl: string = ANTHROPIC_BASE_URL, deps: HttpDeps = {}): ProviderAdapter {
  const headers = (token: string) => ({
    'x-api-key': token,
    'anthropic-version': '2023-06-01',
    'content-type': 'application/json',
  });
  return {
    async validate(token) {
      await callProvider(`${baseUrl}/v1/models?limit=1`, { method: 'GET', headers: headers(token) }, deps);
    },
    async complete({ token, model, system, turns }: CompleteRequest) {
      const body = JSON.stringify({ model, max_tokens: MAX_REPLY_TOKENS, system, messages: turns });
      const json = (await callProvider(`${baseUrl}/v1/messages`, { method: 'POST', headers: headers(token), body }, deps)) as {
        content?: unknown;
      } | null;
      const blocks = Array.isArray(json?.content) ? (json.content as unknown[]) : [];
      for (const block of blocks) {
        const b = block as { type?: unknown; text?: unknown } | null;
        if (b?.type === 'text' && typeof b.text === 'string') return b.text;
      }
      throw new ProviderError('invalid_response');
    },
  };
}
