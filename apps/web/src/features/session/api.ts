import { authorized, SLOW_TIMEOUT_MS } from '../../shared/api';

export type SessionState = 'connected' | 'connecting' | 'disconnected' | 'integration_unavailable';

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
