/** Conexões e avisos em memória, com as mesmas condições do repositório sobre o PostgreSQL. */
import type { ConnectionStore, Link } from '../src/storage/connections.js';
import { type Notices, NOTICE_TYPES } from '../src/storage/storage.js';

export interface Connection {
  /** `null`: reservada ao administrador por criar. */
  accountId: string | null;
  link?: Link;
  notices: Notices;
}

const empty = (): Notices => ({ total: 0, lastReceivedAt: null, types: {} });

export class FakeConnections implements ConnectionStore {
  list: Connection[] = [];

  /**
   * `use` registra a operação e lança quando o armazenamento falso está indisponível; `valid` é a
   * condição de acesso.
   */
  constructor(
    private readonly use: (call: string) => void,
    private readonly valid: (access: Buffer, now: Date) => boolean,
  ) {}

  async findLink(accountId: string): Promise<Link | undefined> {
    this.use('findLink');
    return structuredClone(this.of(accountId)?.link);
  }

  async beginLink(accountId: string, name: string, access: Buffer, now: Date): Promise<boolean> {
    this.use('beginLink');
    if (!this.valid(access, now)) return false;
    const connection = this.of(accountId) ?? this.add(accountId);
    connection.link = { name, state: 'creating' };
    return true;
  }

  async beginEnding(accountId: string, name: string, access: Buffer, now: Date): Promise<boolean> {
    this.use('beginEnding');
    const link = this.of(accountId)?.link;
    if (!this.valid(access, now) || link?.name !== name) return false;
    link.state = 'ending';
    return true;
  }

  async confirmLink(name: string): Promise<void> {
    this.use('confirmLink');
    const link = this.named(name)?.link;
    if (link?.state === 'creating') link.state = 'linked';
  }

  async clearLink(name: string): Promise<void> {
    this.use('clearLink');
    const connection = this.named(name);
    if (connection) delete connection.link;
  }

  async links(): Promise<{ anyConnection: boolean; links: Link[] }> {
    this.use('links');
    const links = this.list.flatMap(({ link }) => (link ? [structuredClone(link)] : []));
    return { anyConnection: this.list.length > 0, links };
  }

  async adoptPreserved(): Promise<void> {
    this.use('adoptPreserved');
    if (this.list.length === 0) this.preserve(null);
  }

  /** O que a criação do administrador faz na mesma transação; não registra operação. */
  administratorCreated(accountId: string): void {
    const unowned = this.list.find((connection) => connection.accountId === null);
    if (unowned) unowned.accountId = accountId;
    else if (this.list.length === 0) this.preserve(accountId);
  }

  read(accountId: string): Notices {
    return structuredClone(this.of(accountId)?.notices ?? empty());
  }

  /** `false`: nenhum vínculo vigente com esse nome. */
  record(linkName: string, event: string, pending: boolean): boolean {
    const connection = this.named(linkName);
    if (!connection || (connection.link?.state === 'creating' && !pending)) return false;
    const { notices } = connection;
    const type = NOTICE_TYPES.find((known) => known === event) ?? 'other';
    const at = new Date().toISOString();
    notices.total += 1;
    notices.lastReceivedAt = at;
    notices.types[type] = { count: (notices.types[type]?.count ?? 0) + 1, lastReceivedAt: at };
    return true;
  }

  /** Avisos guardados em todas as conexões. */
  get total(): number {
    return this.list.reduce((sum, { notices }) => sum + notices.total, 0);
  }

  private of(accountId: string) {
    return this.list.find((connection) => connection.accountId === accountId);
  }

  private named(name: string) {
    return this.list.find((connection) => connection.link?.name === name);
  }

  private add(accountId: string | null): Connection {
    const connection: Connection = { accountId, notices: empty() };
    this.list.push(connection);
    return connection;
  }

  private preserve(accountId: string | null): void {
    this.add(accountId).link = { name: 'operator', state: 'linked' };
  }
}
