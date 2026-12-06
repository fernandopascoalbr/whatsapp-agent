// Único ponto que fala com o backend. Todas as chamadas usam caminhos relativos /api/: o navegador
// só fala com a origem da interface, que repassa ao backend.

const TIMEOUT_MS = 5000;

/**
 * Parear, desconectar e redefinir senha dependem da integração e podem demorar: o prazo da
 * interface (125 s) é maior que o do backend e menor que o do proxy (130 s).
 */
export const SLOW_TIMEOUT_MS = 125_000;

/** O acesso é de outra conta que a da tela (`409 ACCOUNT_CHANGED`): a tela é descartada. */
export class AccountChangedError extends Error {
  constructor() {
    super('conta alterada');
  }
}

/** O acesso da conta acabou ou nunca existiu (`401`): a interface volta ao login. */
export class UnauthorizedError extends Error {
  constructor(readonly code?: string) {
    super('sem acesso');
  }
}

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

export async function send(
  path: string,
  method = 'GET',
  body?: object,
  timeoutMs = TIMEOUT_MS,
  account?: string,
) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(path, {
      method,
      signal: controller.signal,
      headers: {
        ...(method !== 'GET' && { 'x-requested-with': 'whatsapp-agent' }),
        ...(account !== undefined && { 'x-account-name': account }),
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

interface Options {
  /** Nome de acesso da conta que a tela mostra; toda chamada protegida o leva (FR-005). */
  account: string | undefined;
  method?: string;
  body?: object;
  timeoutMs?: number;
}

/**
 * Chamada protegida: `401` vira `UnauthorizedError` e `409 ACCOUNT_CHANGED`, `AccountChangedError`; as demais recusas, inclusive o `503` sem
 * armazenamento, viram `RequestError` e não encerram o acesso.
 */
export async function authorized(path: string, options: Options): Promise<unknown> {
  const response = await send(path, options.method, options.body, options.timeoutMs, options.account);
  refuse(response);
  return response.body;
}

/** Recusas comuns às chamadas protegidas. */
function refuse(response: { status: number; code?: string }): void {
  if (response.status === 401) throw new UnauthorizedError(response.code);
  if (response.status === 409 && response.code === 'ACCOUNT_CHANGED') throw new AccountChangedError();
  if (response.status >= 300) throw new RequestError(response.status, response.code);
}

/** Busca binária protegida (imagem): leva o nome da conta e devolve o conteúdo como `Blob`. */
export async function authorizedBlob(path: string, account: string): Promise<Blob> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(path, {
      signal: controller.signal,
      headers: { 'x-account-name': account },
    });
    const { status } = response;
    if (status !== 200) {
      refuse({ status, code: status < 400 ? undefined : await errorCode(response) });
      throw new RequestError(status);
    }
    return await response.blob();
  } finally {
    clearTimeout(timer);
  }
}
