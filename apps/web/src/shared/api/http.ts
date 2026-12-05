// Único ponto que fala com o backend. Todas as chamadas usam caminhos relativos /api/: o navegador
// só fala com a origem da interface, que repassa ao backend.

const TIMEOUT_MS = 5000;

/** Parear e desconectar dependem da integração e podem demorar. */
export const SLOW_TIMEOUT_MS = 30_000;

/** O acesso de operador acabou ou nunca existiu: a interface volta ao login. */
export class UnauthorizedError extends Error {}

export class RequestError extends Error {
  constructor(readonly status: number) {
    super('falha na requisição');
  }
}

export async function send(path: string, method = 'GET', body?: object, timeoutMs = TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(path, {
      method,
      signal: controller.signal,
      headers: {
        ...(method !== 'GET' && { 'x-requested-with': 'whatsapp-agent' }),
        ...(body && { 'content-type': 'application/json' }),
      },
      body: body && JSON.stringify(body),
    });
    return { status: response.status, body: response.status === 200 ? await response.json() : null };
  } finally {
    clearTimeout(timer);
  }
}

/** Chamada protegida: `401` vira `UnauthorizedError`. */
export async function authorized(
  path: string,
  method = 'GET',
  timeoutMs = TIMEOUT_MS,
): Promise<unknown> {
  const response = await send(path, method, undefined, timeoutMs);
  if (response.status === 401) throw new UnauthorizedError();
  if (response.status !== 200 && response.status !== 204) throw new RequestError(response.status);
  return response.body;
}
