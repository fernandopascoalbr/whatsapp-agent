// Chamada HTTP aos provedores: prazo de 30 s, sem redirecionamento, sem repetição e sem vazar nada (FR-009).
import { ProviderError, type ProviderFailure } from './provider.js';

export const PROVIDER_TIMEOUT_MS = 30_000;

export interface HttpDeps {
  fetch?: typeof fetch;
  /** Relógio injetado nos testes: devolve o sinal que aborta ao fim do prazo. */
  timeout?: (ms: number) => AbortSignal;
}

export function classifyStatus(status: number): ProviderFailure {
  if (status === 401 || status === 403) return 'auth';
  if (status === 402 || status === 429) return 'quota';
  if (status >= 500) return 'unavailable';
  return 'invalid_response';
}

/** Devolve o JSON de um `200`; qualquer outra coisa vira `ProviderError`. Corpo de erro nunca é lido. */
export async function callProvider(
  url: string,
  init: { method: 'GET' | 'POST'; headers: Record<string, string>; body?: string },
  deps: HttpDeps = {},
): Promise<unknown> {
  const signal = (deps.timeout ?? AbortSignal.timeout)(PROVIDER_TIMEOUT_MS);
  let response: Response;
  try {
    response = await (deps.fetch ?? fetch)(url, { ...init, redirect: 'error', signal });
  } catch {
    throw new ProviderError(signal.aborted ? 'timeout' : 'unavailable');
  }
  if (response.status < 200 || response.status >= 300) {
    void response.body?.cancel().catch(() => undefined);
    throw new ProviderError(classifyStatus(response.status));
  }
  try {
    return (await response.json()) as unknown;
  } catch {
    throw new ProviderError(signal.aborted ? 'timeout' : 'invalid_response');
  }
}
