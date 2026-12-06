import { createContext, type ReactNode, useContext } from 'react';

const AccountContext = createContext<string | undefined>(undefined);

/** A conta que a árvore mostra: toda chamada protegida de dentro dela leva este nome. */
export function AccountProvider({ name, children }: { name: string; children: ReactNode }) {
  return <AccountContext.Provider value={name}>{children}</AccountContext.Provider>;
}

export function useAccountName(): string {
  const name = useContext(AccountContext);
  if (name === undefined) throw new Error('fora de uma conta');
  return name;
}
