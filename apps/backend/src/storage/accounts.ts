/** Contas, acessos e controle de tentativas no armazenamento (data-model da 003). */

export type Role = 'administrator' | 'common';

export interface StoredAccount {
  /** Identificador interno: nunca sai em resposta. */
  id: string;
  /** Como digitado na criação. */
  name: string;
  passwordHash: string;
  role: Role;
  active: boolean;
  /** Senha provisória. */
  mustChangePassword: boolean;
  createdAt: Date;
}

export type AccountSummary = Pick<StoredAccount, 'name' | 'role' | 'active' | 'createdAt'>;

/** Toda conta nasce ativa; o identificador é gerado na gravação. */
export type NewAccount = Omit<StoredAccount, 'id' | 'active'>;

export interface AttemptState {
  failedAt: Date[];
  pendingAt: Date[];
  lockedUntil: Date | null;
  /** Quando o controle perde todo efeito. */
  expiresAt: Date;
}

/** Todas as operações têm o prazo do armazenamento e falham com `StorageUnavailableError`. */
export interface AccountStore {
  hasAdministrator(): Promise<boolean>;
  findAdministrator(): Promise<StoredAccount | undefined>;
  /** Sem diferenciar maiúsculas. */
  findByName(name: string): Promise<StoredAccount | undefined>;
  /** Em ordem de criação. */
  list(): Promise<AccountSummary[]>;
  create(account: NewAccount): Promise<'created' | 'name-in-use' | 'administrator-exists'>;
  /** Desativar apaga os acessos. */
  setActive(id: string, active: boolean): Promise<void>;
  /** Grava senha e marca; apaga os acessos e o controle de tentativas, em uma transação. */
  replacePassword(id: string, hash: string, mustChange: boolean, attemptKey: Buffer): Promise<void>;
  /**
   * Troca pela própria pessoa, só se a conta está ativa e o hash ainda é o conferido: mantém o
   * acesso `keep` e apaga os demais.
   */
  changePassword(id: string, expectedHash: string, hash: string, keep: Buffer): Promise<boolean>;
  /** Só se a conta está ativa e o hash ainda é o conferido. */
  openAccess(
    id: string,
    expectedHash: string,
    token: Buffer,
    now: Date,
    expiresAt: Date,
  ): Promise<boolean>;
  /** Somente de conta ativa e ainda não expirado. */
  findAccess(token: Buffer, now: Date): Promise<StoredAccount | undefined>;
  endAccess(token: Buffer): Promise<void>;
  /** Leitura e gravação atômicas do controle de uma chave; `state` ausente apaga. */
  updateAttempts<T>(
    key: Buffer,
    change: (state: AttemptState | undefined) => { state: AttemptState | undefined; result: T },
  ): Promise<T>;
  purgeExpired(now: Date): Promise<void>;
}
