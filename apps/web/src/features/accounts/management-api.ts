import { authorized, SLOW_TIMEOUT_MS } from '../../shared/api';
import type { Identity } from './api';

/** Tudo o que a gestão sabe de uma conta (contracts/http-api.md). */
export interface ManagedAccount {
  name: string;
  role: Identity['role'];
  status: 'active' | 'disabled';
  createdAt: string;
}

export async function fetchAccounts(account: string): Promise<ManagedAccount[]> {
  const { accounts } = (await authorized('/api/accounts', { account })) as {
    accounts?: ManagedAccount[];
  };
  if (!Array.isArray(accounts)) throw new Error('resposta inválida');
  return accounts;
}

// Nome e senha seguem somente no corpo: nada deles aparece em URL.
export const createAccount = (account: string, name: string, password: string) =>
  authorized('/api/accounts', { method: 'POST', account, body: { name, password } });

export const setAccountStatus = (account: string, name: string, status: ManagedAccount['status']) =>
  authorized('/api/accounts/status', { method: 'PUT', account, body: { name, status } });

/** Encerra o vínculo de WhatsApp da conta antes de gravar: depende da integração. */
export const setProvisionalPassword = (account: string, name: string, password: string) =>
  authorized('/api/accounts/password', {
    method: 'PUT',
    account,
    timeoutMs: SLOW_TIMEOUT_MS,
    body: { name, password },
  });
