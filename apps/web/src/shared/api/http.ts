// Único ponto que fala com o backend. Todas as chamadas usam caminhos relativos /api/: o navegador
// só fala com a origem da interface, que repassa ao backend.

const TIMEOUT_MS = 5000;

/** Parear e desconectar dependem da integração e podem demorar. */
export const SLOW_TIMEOUT_MS = 30_000;

/** O acesso de operador acabou ou nunca existiu: a interface volta ao login. */
export class UnauthorizedError extends Error {}

/** Recusa do backend: o status e o código estável do corpo, quando houver (contracts/http-api.md). */
export class RequestError extends Error {
  constructor(
    readonly status: number,
    readonly code?: string,
  ) {
    super('falha na requisição');
  }
}

/** `error.code` de uma recusa; corpo ausente, ilegível ou fora do formato não tem código. */
async function errorCode(response: Response): Promise<string | undefined> {
  try {
    const body = (await response.json()) as { error?: { code?: unknown } } | null;
    const code = body?.error?.code;
    return typeof code === 'string' ? code : undefined;
  } catch {
    return undefined;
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
    const { status } = response;
    return {
      status,
      body: status === 200 ? ((await response.json()) as unknown) : null,
      code: status < 400 ? undefined : await errorCode(response),
    };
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
  if (response.status !== 200 && response.status !== 204) {
    throw new RequestError(response.status, response.code);
  }
  return response.body;
}
