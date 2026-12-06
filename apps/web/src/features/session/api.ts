import { authorized, SLOW_TIMEOUT_MS } from '../../shared/api';

const STATES = ['connected', 'connecting', 'disconnected', 'integration_unavailable'] as const;

export type SessionState = (typeof STATES)[number] | 'unknown';

/** Um estado que a interface não conhece vira "desconhecido". */
export async function fetchSession(account: string): Promise<SessionState> {
  const body = (await authorized('/api/whatsapp/session', { account })) as { state?: unknown } | null;
  return STATES.find((state) => state === body?.state) ?? 'unknown';
}

export const requestPairing = async (account: string) =>
  (
    (await authorized('/api/whatsapp/session/pairing', {
      method: 'POST',
      account,
      timeoutMs: SLOW_TIMEOUT_MS,
    })) as {
      qrCode: string | null;
    }
  ).qrCode;

export const disconnectSession = (account: string) =>
  authorized('/api/whatsapp/session', { method: 'DELETE', account, timeoutMs: SLOW_TIMEOUT_MS });
