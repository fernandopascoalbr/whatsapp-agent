import { callProvider, type HttpDeps } from './http.js';
import { MAX_REPLY_TOKENS, ProviderError, type CompleteRequest, type ProviderAdapter } from './provider.js';

export const OPENAI_BASE_URL = 'https://api.openai.com';

export function openaiAdapter(baseUrl: string = OPENAI_BASE_URL, deps: HttpDeps = {}): ProviderAdapter {
  const headers = (token: string) => ({ authorization: `Bearer ${token}`, 'content-type': 'application/json' });
  return {
    async validate(token) {
      await callProvider(`${baseUrl}/v1/models`, { method: 'GET', headers: headers(token) }, deps);
    },
    async complete({ token, model, system, turns }: CompleteRequest) {
      const body = JSON.stringify({
        model,
        max_completion_tokens: MAX_REPLY_TOKENS,
        messages: [{ role: 'system', content: system }, ...turns],
      });
      const json = (await callProvider(`${baseUrl}/v1/chat/completions`, { method: 'POST', headers: headers(token), body }, deps)) as {
        choices?: { message?: { content?: unknown } }[];
      } | null;
      const content = json?.choices?.[0]?.message?.content;
      if (typeof content !== 'string' || content.trim() === '') throw new ProviderError('invalid_response');
      return content;
    },
  };
}
