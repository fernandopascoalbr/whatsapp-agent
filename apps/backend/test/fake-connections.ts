/** Conexões e avisos em memória, com as mesmas condições do repositório sobre o PostgreSQL. */
import type { ConnectionStore, Link } from '../src/storage/connections.js';
import {
  CURRENT_ACCEPT_VERSION,
  type InboundMessage,
  type InboxSettings,
  type InboxStore,
  type RecordResult,
} from '../src/storage/index.js';
import { type Notices, NOTICE_TYPES } from '../src/storage/storage.js';
import { emptySettings, type FakeInbox, type Settings } from './fake-inbox.js';

export interface Connection {
  /** `null`: reservada ao administrador por criar. */
  accountId: string | null;
  link?: Link;
  notices: Notices;
  /** Aceite, início da coleta e selo; criado quando falta. */
  settings?: Settings;
}

const settingsOf = (connection: Connection): Settings => (connection.settings ??= emptySettings());

const empty = (): Notices => ({ total: 0, lastReceivedAt: null, types: {} });

export class FakeConnections implements ConnectionStore, Pick<InboxStore, 'settings' | 'accept' | 'setGroupName' | 'setRetention' | 'erase'> {
  list: Connection[] = [];

  /**
   * `use` registra a operação e lança quando o armazenamento falso está indisponível; `valid` é a
   * condição de acesso.
   */
  constructor(
    private readonly use: (call: string) => void,
    private readonly valid: (access: Buffer, now: Date) => boolean,
    private readonly inbox: FakeInbox,
    private readonly active: (accountId: string) => boolean,
  ) {}

  async findLink(accountId: string): Promise<Link | undefined> {
    this.use('findLink');
    return structuredClone(this.of(accountId)?.link);
  }

  async beginLink(
    accountId: string,
    name: string,
    access: Buffer,
    now: Date,
    accept?: number,
  ): Promise<boolean> {
    this.use('beginLink');
    if (!this.valid(access, now)) return false;
    const connection = this.of(accountId) ?? this.add(accountId);
    connection.link = { name, state: 'creating' };
    settingsOf(connection).collectFrom = now;
    if (accept === CURRENT_ACCEPT_VERSION) {
      settingsOf(connection).acceptedVersion = accept;
      settingsOf(connection).acceptedAt = now;
    }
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

  /** O que a reativação da conta faz na conexão dela; não registra operação. */
  reactivated(accountId: string, now: Date): void {
    const connection = this.of(accountId);
    if (connection) settingsOf(connection).collectFrom = now;
  }

  /** A selagem da redefinição de senha: o conteúdo anterior deixa de ser lido; não registra operação. */
  sealed(accountId: string, at: Date): void {
    const connection = this.of(accountId);
    if (!connection) return;
    const settings = settingsOf(connection);
    settings.seal += 1;
    settings.sealedAt = at;
  }

  /** `counted: false`: nenhum vínculo vigente com esse nome ou aviso repetido. */
  record(
    linkName: string,
    event: string,
    pending: boolean,
    message?: InboundMessage,
    now: Date = new Date(),
  ): RecordResult {
    const connection = this.named(linkName);
    if (!connection || (connection.link?.state === 'creating' && !pending)) {
      return { counted: false, stored: false };
    }
    let result: { stored: boolean; needsGroupName?: string } = { stored: false };
    if (message) {
      const owner = connection.accountId;
      const collected = this.inbox.collect(
        connection,
        settingsOf(connection),
        connection.link?.state === 'linked',
        owner !== null && this.active(owner),
        message,
        now,
      );
      if (collected.repeated) return { counted: false, stored: false, repeated: true };
      result = collected.needsGroupName
        ? { stored: collected.stored, needsGroupName: collected.needsGroupName }
        : { stored: collected.stored };
    }
    const { notices } = connection;
    const type = NOTICE_TYPES.find((known) => known === event) ?? 'other';
    const at = new Date().toISOString();
    notices.total += 1;
    notices.lastReceivedAt = at;
    notices.types[type] = { count: (notices.types[type]?.count ?? 0) + 1, lastReceivedAt: at };
    return { counted: true, ...result };
  }

  async settings(accountId: string): Promise<InboxSettings | undefined> {
    this.use('settings');
    const connection = this.of(accountId);
    if (!connection) return undefined;
    const { acceptedVersion, collectFrom, retentionDays, sealedAt } = settingsOf(connection);
    return { acceptedVersion, collectFrom, retentionDays, sealedAt, linkState: connection.link?.state ?? null };
  }

  async accept(accountId: string, access: Buffer, now: Date): Promise<boolean> {
    this.use('accept');
    if (!this.valid(access, now)) return false;
    const settings = settingsOf(this.of(accountId) ?? this.add(accountId));
    if (settings.acceptedVersion !== CURRENT_ACCEPT_VERSION) {
      settings.acceptedVersion = CURRENT_ACCEPT_VERSION;
      settings.acceptedAt = now;
      settings.collectFrom = now;
    }
    return true;
  }

  async setGroupName(linkName: string, groupJid: string, name: string, now: Date): Promise<void> {
    this.use('setGroupName');
    const connection = this.named(linkName);
    if (connection) this.inbox.rename(connection, settingsOf(connection).seal, groupJid, name, now);
  }

  async setRetention(accountId: string, days: number, access: Buffer, now: Date): Promise<boolean> {
    this.use('setRetention');
    if (!this.valid(access, now)) return false;
    const connection = this.of(accountId) ?? this.add(accountId);
    const settings = settingsOf(connection);
    if (days > settings.retentionDays) this.inbox.expire(connection, settings.retentionDays, now);
    settings.retentionDays = days;
    return true;
  }

  async erase(accountId: string, access: Buffer, now: Date): Promise<boolean> {
    this.use('erase');
    if (!this.valid(access, now)) return false;
    const connection = this.of(accountId);
    if (connection) {
      this.inbox.wipe(connection);
      settingsOf(connection).seal += 1;
    }
    return true;
  }

  /** A conexão da conta e a configuração dela, para as leituras do conteúdo. */
  scope(accountId: string): { connection: object; settings: Settings } | undefined {
    const connection = this.of(accountId);
    return connection ? { connection, settings: settingsOf(connection) } : undefined;
  }

  scopeOf(connection: object): Settings | undefined {
    return this.list.includes(connection as Connection) ? settingsOf(connection as Connection) : undefined;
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
