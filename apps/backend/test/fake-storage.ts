/** Armazenamento falso, em memória, com os controles que os testes sem Docker precisam. */
import { setTimeout as delay } from 'node:timers/promises';
import { FakeAccounts } from './fake-accounts.js';
import { FakeConnections } from './fake-connections.js';
import { FakeInbox } from './fake-inbox.js';
import { FakeAgentStore } from './fake-agent.js';
import { CURRENT_ACCEPT_VERSION, type InboundMessage, type RecordResult } from '../src/storage/index.js';
import {
  type Notices,
  type Storage,
  StorageUnavailableError,
} from '../src/storage/storage.js';

export class FakeStorage implements Storage {
  prepared = true;
  available = true;
  /** Atraso de `isAvailable`. */
  delayMs = 0;
  /** Erro inesperado a lançar nas operações de uso. */
  failure: Error | undefined;
  /** Segura as gravações até ser resolvida. */
  gate: Promise<void> | undefined;
  /** Operações de uso pedidas, com o texto recebido. */
  calls: string[] = [];

  /** Contas em memória, com a mesma indisponibilidade das demais operações. */
  readonly accounts: FakeAccounts = new FakeAccounts(
    () => this.check(),
    (id) => this.connections.administratorCreated(id),
    (id, now) => this.connections.reactivated(id, now),
    (id, at) => {
      this.connections.sealed(id, at);
      this.agent.fake.reset(id);
    },
  );
  /** Agente em memória (`fake-agent.ts`); as regras de FR-005 são provadas no PostgreSQL real. */
  readonly agent = new FakeAgentStore();
  /** Conteúdo da caixa de entrada em memória. */
  readonly inbox = new FakeInbox();
  /** Conexões e avisos em memória; também responde pela caixa de entrada. */
  readonly connections: FakeConnections = new FakeConnections(
    (call) => this.use(call),
    (access, now) => this.accounts.isValid(access, now),
    this.inbox,
    (id) => this.accounts.accounts.some((account) => account.id === id && account.active),
  );

  constructor(state: Partial<Pick<FakeStorage, 'prepared' | 'available'>> = {}) {
    Object.assign(this, state);
    this.inbox.store = this.connections;
    this.agent.fake.isValid = (access, now) => this.accounts.isValid(access, now);
    this.agent.contactOf = (id, contactId, now) => this.inbox.directContact(id, contactId, now);
    this.inbox.manualOf = (id, number) => this.agent.marks.has(`${id}|${number}`);
    this.agent.fake.collecting = (id) => {
      const settings = this.connections.scope(id)?.settings;
      return settings?.collectFrom != null && settings.acceptedVersion === CURRENT_ACCEPT_VERSION;
    };
  }

  start(): void {}

  async stop(): Promise<void> {}

  async openPrepared(): Promise<boolean> {
    return this.prepared && this.available;
  }

  isPrepared(): boolean {
    return this.prepared;
  }

  async isAvailable(): Promise<boolean> {
    if (this.delayMs > 0) await delay(this.delayMs);
    return this.prepared && this.available;
  }

  async readNotices(accountId: string): Promise<Notices> {
    this.use('read');
    return this.connections.read(accountId);
  }

  async recordNotice(
    linkName: string,
    event: string,
    pending: boolean,
    message?: InboundMessage,
    now?: Date,
  ): Promise<RecordResult> {
    this.use(`record ${event}`);
    await this.gate;
    return this.connections.record(linkName, event, pending, message, now);
  }

  get recorded(): string[] {
    return this.calls.filter((call) => call.startsWith('record '));
  }

  private use(call: string): void {
    this.calls.push(call);
    this.check();
  }

  private check(): void {
    if (this.failure) throw this.failure;
    if (!this.prepared || !this.available) throw new StorageUnavailableError();
  }
}
