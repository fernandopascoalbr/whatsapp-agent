import { authorized, SLOW_TIMEOUT_MS } from '../../shared/api';

const STATES = ['connected', 'connecting', 'disconnected', 'integration_unavailable'] as const;

export type SessionState = (typeof STATES)[number] | 'unknown';

/** Um estado que a interface não conhece vira "desconhecido". */
export async function fetchSession(): Promise<SessionState> {
  const body = (await authorized('/api/whatsapp/session')) as { state?: unknown } | null;
  return STATES.find((state) => state === body?.state) ?? 'unknown';
}

export const requestPairing = async () =>
  (
    (await authorized('/api/whatsapp/session/pairing', {
      method: 'POST',
      timeoutMs: SLOW_TIMEOUT_MS,
    })) as {
      qrCode: string | null;
    }
  ).qrCode;

export const disconnectSession = () =>
  authorized('/api/whatsapp/session', { method: 'DELETE', timeoutMs: SLOW_TIMEOUT_MS });
