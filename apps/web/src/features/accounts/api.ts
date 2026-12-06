import { authorized, RequestError, send } from '../../shared/api';

export interface Identity {
  name: string;
  role: 'administrator' | 'common';
  passwordChangeRequired: boolean;
}

/** Um papel que a interface não conhece não libera nada: vale como conta comum. */
function identity(body: unknown): Identity {
  const { name, role, passwordChangeRequired } = (body ?? {}) as Partial<Identity>;
  if (typeof name !== 'string') throw new Error('resposta inválida');
  return {
    name,
    role: role === 'administrator' ? 'administrator' : 'common',
    passwordChangeRequired: passwordChangeRequired === true,
  };
}

/** A senha segue somente no corpo deste pedido; não é guardada em lugar nenhum. */
export async function login(name: string, password: string): Promise<Identity> {
  const { status, body, code } = await send('/api/session', 'POST', { name, password });
  if (status !== 200) throw new RequestError(status, code);
  return identity(body);
}

/** Única chamada protegida sem o nome: é ela que diz à tela qual é a conta. */
export const fetchIdentity = async () => identity(await authorized('/api/session', { account: undefined }));

export const logout = (account: string) =>
  authorized('/api/session', { method: 'DELETE', account });

export const changePassword = (account: string, currentPassword: string, newPassword: string) =>
  authorized('/api/session/password', {
    method: 'PUT',
    account,
    body: { currentPassword, newPassword },
  });
