// Todas as chamadas usam caminhos relativos /api/: o navegador só fala com a origem da interface,
// que repassa ao backend.

export type Integration = 'available' | 'unauthenticated' | 'unavailable';

export interface Health {
  backend: 'available' | 'unavailable';
  whatsappIntegration: Integration | 'unknown';
}

const TIMEOUT_MS = 5000;
const INTEGRATION: readonly string[] = ['available', 'unauthenticated', 'unavailable'];
const UNREACHABLE: Health = { backend: 'unavailable', whatsappIntegration: 'unknown' };

/** Nunca rejeita nem fica pendente: falha, demora ou resposta inválida viram "indisponível". */
export async function fetchHealth(): Promise<Health> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch('/api/health', { signal: controller.signal });
    if (response.status !== 200) return UNREACHABLE;
    const body = (await response.json()) as Partial<Health> | null;
    if (body?.backend !== 'available' || !INTEGRATION.includes(body.whatsappIntegration ?? '')) {
      return UNREACHABLE;
    }
    return { backend: 'available', whatsappIntegration: body.whatsappIntegration as Integration };
  } catch {
    return UNREACHABLE;
  } finally {
    clearTimeout(timer);
  }
}

export type SessionState = 'connected' | 'connecting' | 'disconnected' | 'integration_unavailable';

export interface Notices {
  total: number;
  lastReceivedAt: string | null;
  types: Record<string, { count: number; lastReceivedAt: string }>;
}

/** O acesso de operador acabou ou nunca existiu: a interface volta ao login. */
export class UnauthorizedError extends Error {}

export class RequestError extends Error {
  constructor(readonly status: number) {
    super('falha na requisição');
  }
}

/** Parear e desconectar dependem da integração e podem demorar. */
const SLOW_TIMEOUT_MS = 30_000;

async function send(path: string, method = 'GET', body?: object, timeoutMs = TIMEOUT_MS) {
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
async function authorized(path: string, method = 'GET', timeoutMs = TIMEOUT_MS): Promise<unknown> {
  const response = await send(path, method, undefined, timeoutMs);
  if (response.status === 401) throw new UnauthorizedError();
  if (response.status !== 200 && response.status !== 204) throw new RequestError(response.status);
  return response.body;
}

/** O segredo segue somente no corpo deste pedido; não é guardado em lugar nenhum. */
export async function login(secret: string): Promise<'ok' | 'denied' | 'failed'> {
  try {
    const { status } = await send('/api/operator/session', 'POST', { secret });
    if (status === 204) return 'ok';
    return status === 401 ? 'denied' : 'failed';
  } catch {
    return 'failed';
  }
}

export const checkAccess = () => authorized('/api/operator/session');

export const logout = () => authorized('/api/operator/session', 'DELETE');

export const fetchSession = async () =>
  ((await authorized('/api/whatsapp/session')) as { state: SessionState }).state;

export const requestPairing = async () =>
  (
    (await authorized('/api/whatsapp/session/pairing', 'POST', SLOW_TIMEOUT_MS)) as {
      qrCode: string | null;
    }
  ).qrCode;

export const disconnectSession = () =>
  authorized('/api/whatsapp/session', 'DELETE', SLOW_TIMEOUT_MS);

export const fetchNotices = async () => (await authorized('/api/whatsapp/notices')) as Notices;
