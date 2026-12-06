/** `pg` falso: um pool cujas respostas o teste controla, instrução a instrução. */
import { EventEmitter } from 'node:events';
import type { PoolLike } from '../src/storage/postgres-storage.js';

export type Answer = { rows: Record<string, unknown>[] };
export type Responder = (sql: string, values?: unknown[]) => Promise<Answer>;

export const rows = (...list: Record<string, unknown>[]): Promise<Answer> =>
  Promise.resolve({ rows: list });

/** Armazenamento já na versão esperada: nada a aplicar. */
export const upToDate: Responder = (sql) =>
  /FROM schema_migration/.test(sql)
    ? rows({ version: 1 }, { version: 2 }, { version: 3 }, { version: 4 }, { version: 5 }, { version: 6 })
    : rows();

export class FakeClient extends EventEmitter {
  sent: string[] = [];
  released: boolean[] = [];

  constructor(private readonly pool: FakePool) {
    super();
  }

  query(sql: string, values?: unknown[]): Promise<Answer> {
    this.sent.push(sql);
    this.pool.sent.push(sql);
    return this.pool.respond(sql, values);
  }

  release(destroy?: boolean): void {
    this.released.push(destroy === true);
    if (destroy !== true) this.pool.idle.push(this);
  }
}

export class FakePool extends EventEmitter implements PoolLike {
  sent: string[] = [];
  clients: FakeClient[] = [];
  idle: FakeClient[] = [];
  ended = false;
  respond: Responder = upToDate;
  /** Substitui a obtenção de conexão. */
  connecting: (() => Promise<void>) | undefined;
  attempts = 0;

  async connect(): Promise<FakeClient> {
    this.attempts += 1;
    await this.connecting?.();
    const reused = this.idle.pop();
    if (reused) return reused;
    const client = new FakeClient(this);
    this.clients.push(client);
    this.emit('connect', client);
    return client;
  }

  async end(): Promise<void> {
    this.ended = true;
  }
}
