/** Armazenamento de contas em memória, com as mesmas condições do repositório sobre o PostgreSQL. */
import { randomUUID } from 'node:crypto';
import type {
  AccountStore,
  AccountSummary,
  AttemptState,
  NewAccount,
  StoredAccount,
} from '../src/storage/accounts.js';
import { StorageUnavailableError } from '../src/storage/storage.js';

interface Access {
  accountId: string;
  expiresAt: Date;
}

const hex = (key: Buffer) => key.toString('hex');

export class FakeAccounts implements AccountStore {
  /** Operações pedidas, pelo nome do método. */
  calls: string[] = [];
  accounts: StoredAccount[] = [];
  /** Por hash do token, em hexadecimal. */
  accesses = new Map<string, Access>();
  /** Por chave de tentativas, em hexadecimal. */
  attempts = new Map<string, AttemptState>();

  /**
   * `check` lança quando o armazenamento falso está indisponível; `administratorCreated` é a parte
   * da criação do administrador que toca as conexões.
   */
  constructor(
    private readonly check: () => void,
    private readonly administratorCreated: (id: string) => void,
    private readonly reactivated: (id: string, now: Date) => void = () => {},
    private readonly sealed: (id: string, at: Date) => void = () => {},
  ) {}

  /** Condição de acesso: não expirado e de conta ativa. Não registra operação. */
  isValid(token: Buffer, now: Date): boolean {
    const access = this.accesses.get(hex(token));
    return !!access && access.expiresAt > now && !!this.byId(access.accountId)?.active;
  }

  async hasAdministrator(): Promise<boolean> {
    this.use('hasAdministrator');
    return this.accounts.some((account) => account.role === 'administrator');
  }

  async findAdministrator(): Promise<StoredAccount | undefined> {
    this.use('findAdministrator');
    return copy(this.accounts.find((account) => account.role === 'administrator'));
  }

  async findByName(name: string): Promise<StoredAccount | undefined> {
    this.use('findByName');
    return copy(this.named(name));
  }

  async list(): Promise<AccountSummary[]> {
    this.use('list');
    return [...this.accounts]
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .map(({ name, role, active, createdAt }) => ({ name, role, active, createdAt }));
  }

  async create(account: NewAccount): Promise<'created' | 'name-in-use' | 'administrator-exists'> {
    this.use('create');
    const administrator = account.role === 'administrator';
    if (administrator && this.accounts.some((other) => other.role === 'administrator')) {
      return 'administrator-exists';
    }
    if (this.named(account.name)) return 'name-in-use';
    const id = randomUUID();
    this.accounts.push({ ...structuredClone(account), id, active: true });
    if (administrator) this.administratorCreated(id);
    return 'created';
  }

  async setActive(id: string, active: boolean, now: Date = new Date()): Promise<void> {
    this.use('setActive');
    const account = this.byId(id);
    if (!account) return;
    // O banco recusa desativar o administrador.
    if (!active && account.role === 'administrator') throw new StorageUnavailableError();
    const was = account.active;
    account.active = active;
    if (!active) this.endAll(id);
    else if (!was) this.reactivated(id, now);
  }

  async replacePassword(
    id: string,
    hash: string,
    mustChange: boolean,
    attemptKey: Buffer,
    requester?: { token: Buffer; now: Date; sealAt?: Date },
  ): Promise<boolean> {
    this.use('replacePassword');
    if (requester && !this.isValid(requester.token, requester.now)) return false;
    const account = this.byId(id);
    if (account) Object.assign(account, { passwordHash: hash, mustChangePassword: mustChange });
    if (requester?.sealAt) this.sealed(id, requester.sealAt);
    this.endAll(id);
    this.attempts.delete(hex(attemptKey));
    return !!account;
  }

  async changePassword(
    id: string,
    expectedHash: string,
    hash: string,
    keep: Buffer,
    now: Date,
  ): Promise<boolean> {
    this.use('changePassword');
    const account = this.matching(id, expectedHash);
    const access = this.accesses.get(hex(keep));
    if (!account || access?.accountId !== id || access.expiresAt <= now) return false;
    Object.assign(account, { passwordHash: hash, mustChangePassword: false });
    this.endAll(id, hex(keep));
    return true;
  }

  async openAccess(
    id: string,
    expectedHash: string,
    token: Buffer,
    _now: Date,
    expiresAt: Date,
  ): Promise<boolean> {
    this.use('openAccess');
    if (!this.matching(id, expectedHash)) return false;
    this.accesses.set(hex(token), { accountId: id, expiresAt: new Date(expiresAt) });
    return true;
  }

  async findAccess(token: Buffer, now: Date): Promise<StoredAccount | undefined> {
    this.use('findAccess');
    const access = this.accesses.get(hex(token));
    if (!access || access.expiresAt <= now) return undefined;
    const account = this.byId(access.accountId);
    return account?.active ? copy(account) : undefined;
  }

  async endAccess(token: Buffer): Promise<void> {
    this.use('endAccess');
    this.accesses.delete(hex(token));
  }

  /** `change` é síncrona: leitura e gravação são atômicas como no banco. */
  async updateAttempts<T>(
    key: Buffer,
    change: (state: AttemptState | undefined) => { state: AttemptState | undefined; result: T },
  ): Promise<T> {
    this.use('updateAttempts');
    const { state, result } = change(structuredClone(this.attempts.get(hex(key))));
    if (state) this.attempts.set(hex(key), structuredClone(state));
    else this.attempts.delete(hex(key));
    return result;
  }

  async purgeExpired(now: Date): Promise<void> {
    this.use('purgeExpired');
    for (const [key, access] of this.accesses) {
      if (access.expiresAt <= now) this.accesses.delete(key);
    }
    for (const [key, state] of this.attempts) {
      if (state.expiresAt <= now) this.attempts.delete(key);
    }
  }

  private use(call: string): void {
    this.calls.push(call);
    this.check();
  }

  private byId(id: string) {
    return this.accounts.find((account) => account.id === id);
  }

  private named(name: string) {
    const wanted = name.toLowerCase();
    return this.accounts.find((account) => account.name.toLowerCase() === wanted);
  }

  private matching(id: string, hash: string) {
    const account = this.byId(id);
    return account?.active && account.passwordHash === hash ? account : undefined;
  }

  private endAll(accountId: string, keep?: string): void {
    for (const [key, access] of this.accesses) {
      if (access.accountId === accountId && key !== keep) this.accesses.delete(key);
    }
  }
}

/** Quem lê recebe uma cópia: alterar o resultado não altera o armazenado. */
const copy = (account: StoredAccount | undefined) => account && structuredClone(account);
