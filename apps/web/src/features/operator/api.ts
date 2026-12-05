import { authorized, send } from '../../shared/api';

/** O segredo segue somente no corpo deste pedido; não é guardado em lugar nenhum. */
export async function login(secret: string): Promise<'ok' | 'denied' | 'failed'> {
  try {
    const { status, code } = await send('/api/operator/session', 'POST', { secret });
    if (status === 204) return 'ok';
    return code === 'INVALID_CREDENTIALS' ? 'denied' : 'failed';
  } catch {
    return 'failed';
  }
}

export const checkAccess = () => authorized('/api/operator/session');

export const logout = () => authorized('/api/operator/session', 'DELETE');
