/** Armazenamento falso, em memória, com os controles que os testes sem Docker precisam. */
import { setTimeout as delay } from 'node:timers/promises';
import { FakeAccounts } from './fake-accounts.js';
import {
  NOTICE_TYPES,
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
  notices: Notices = { total: 0, lastReceivedAt: null, types: {} };

  /** Contas em memória, com a mesma indisponibilidade das demais operações. */
  readonly accounts = new FakeAccounts(() => this.check());

  constructor(state: Partial<Pick<FakeStorage, 'prepared' | 'available'>> = {}) {
    Object.assign(this, state);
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

  async readNotices(): Promise<Notices> {
    this.use('read');
    return structuredClone(this.notices);
  }

  async recordNotice(event: string): Promise<void> {
    this.use(`record ${event}`);
    await this.gate;
    const type = NOTICE_TYPES.find((known) => known === event) ?? 'other';
    const at = new Date().toISOString();
    this.notices.total += 1;
    this.notices.lastReceivedAt = at;
    this.notices.types[type] = {
      count: (this.notices.types[type]?.count ?? 0) + 1,
      lastReceivedAt: at,
    };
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
