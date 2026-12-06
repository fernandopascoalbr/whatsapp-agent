import { authorized } from '../../shared/api';
import type { Identity } from './api';

/** Tudo o que a gestão sabe de uma conta (contracts/http-api.md). */
export interface ManagedAccount {
  name: string;
  role: Identity['role'];
  status: 'active' | 'disabled';
  createdAt: string;
}

export async function fetchAccounts(): Promise<ManagedAccount[]> {
  const { accounts } = (await authorized('/api/accounts')) as {
    accounts?: ManagedAccount[];
  };
  if (!Array.isArray(accounts)) throw new Error('resposta inválida');
  return accounts;
}

// Nome e senha seguem somente no corpo: nada deles aparece em URL.
export const createAccount = (name: string, password: string) =>
  authorized('/api/accounts', { method: 'POST', body: { name, password } });

export const setAccountStatus = (name: string, status: ManagedAccount['status']) =>
  authorized('/api/accounts/status', { method: 'PUT', body: { name, status } });

export const setProvisionalPassword = (name: string, password: string) =>
  authorized('/api/accounts/password', {
    method: 'PUT',
    body: { name, password },
  });
