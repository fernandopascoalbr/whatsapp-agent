import pg from 'pg';
import type { Config } from '../shared/config.js';
import { log, logStorageStepFailure } from '../shared/log.js';
import { agentStore } from './agent-repository.js';
import { accountStore } from './accounts-repository.js';
import { connectionStore } from './connections-repository.js';
import { type PoolLike, withConnection } from './deadline.js';
import { inboxStore } from './inbox-repository.js';
import { ingest } from './inbox-ingest.js';
import type { Hooks, InboundMessage, RecordResult } from './inbox.js';
import { type Migration, migrations as known, type Query } from './migrations/index.js';
import { migrate, PreparationError, readVersions } from './migrator.js';
import * as repository from './notices-repository.js';
import {
  NOTICE_TYPES,
  type Notices,
  type Storage,
  StorageUnavailableError,
} from './storage.js';

export type { ClientLike, PoolLike } from './deadline.js';

/** Prazo único de cada operação de uso, incluindo obter a conexão: sobra margem para responder em 4 s. */
export const OPERATION_MS = 3500;
const PREPARATION_MS = 10_000;
const RETRY_MS = 2000;
const CLOSE_MS = 1000;

/** Banco e usuário do backend, criados pelo próprio armazenamento (infra/appdb). */
const DATABASE = 'app';
const USER = 'app_backend';

const CREDENTIAL_CODES = ['28P01', '28000'];

export type PoolOptions = pg.PoolConfig;

export interface Dependencies {
  createPool?: (options: PoolOptions) => PoolLike;
  migrations?: readonly Migration[];
  /** Pontos de pausa, somente para testes de concorrência. */
  hooks?: Hooks;
}

const ignore = () => {};

/** Única parte que fala com o PostgreSQL. Nenhum erro do `pg` é repassado nem registrado. */
export class PostgresStorage implements Storage {
  private readonly pool: PoolLike;
  private readonly steps: readonly Migration[];
  private readonly open = new Set<() => void>();
  /** Preparado agora: libera leitura e gravação. */
  private ready = false;
  private preparedOnce = false;
  private preparing = false;
  private stopped = false;
  private retry: NodeJS.Timeout | undefined;
  private lastReport: string | undefined;
  private readonly hooks: Hooks | undefined;
  readonly accounts = accountStore((work) => this.use(work), () => this.hooks);
  readonly connections = connectionStore((work) => this.use(work));
  readonly inbox = inboxStore((work) => this.use(work));
  readonly agent = agentStore((work) => this.use(work), () => this.hooks);

  constructor(
    private readonly config: Config,
    dependencies: Dependencies = {},
  ) {
    const createPool =
      dependencies.createPool ?? ((options) => new pg.Pool(options) as unknown as PoolLike);
    this.steps = dependencies.migrations ?? known;
    this.hooks = dependencies.hooks;
    this.pool = createPool({
      host: config.appDbHost,
      port: config.appDbPort,
      database: DATABASE,
      user: USER,
      password: config.appDbPassword,
      max: 10,
      connectionTimeoutMillis: 5000,
      keepAlive: true,
    });
    // Uma conexão derrubada emite `error`; sem tratador, isso encerraria o processo.
    this.pool.on('error', ignore);
    this.pool.on('connect', (client) => void client.on('error', ignore));
  }

  start(): void {
    if (this.stopped || this.preparing || this.ready) return;
    this.preparing = true;
    void this.prepare();
  }

  async openPrepared(): Promise<boolean> {
    if (this.stopped) return false;
    this.ready = await this.matches().catch(() => false);
    this.preparedOnce ||= this.ready;
    return this.ready;
  }

  async stop(): Promise<void> {
    if (this.stopped) return;
    this.stopped = true;
    this.ready = false;
    clearTimeout(this.retry);
    for (const abort of [...this.open]) abort();
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([
      this.pool.end().catch(ignore),
      new Promise<void>((resolve) => (timer = setTimeout(resolve, CLOSE_MS))),
    ]);
    clearTimeout(timer);
  }

  isPrepared(): boolean {
    return this.preparedOnce;
  }

  async isAvailable(): Promise<boolean> {
    if (!this.ready) return false;
    try {
      if (await this.matches()) return true;
      // A estrutura mudou por fora: nada é lido nem gravado até uma nova preparação.
      this.ready = false;
      this.start();
      return false;
    } catch {
      return false;
    }
  }

  readNotices(accountId: string): Promise<Notices> {
    return this.use((query) => repository.readNotices(query, accountId));
  }

  recordNotice(
    linkName: string,
    event: string,
    pending: boolean,
    message?: InboundMessage,
    now: Date = new Date(),
  ): Promise<RecordResult> {
    const type = NOTICE_TYPES.find((name) => name === event) ?? 'other';
    if (message) {
      return this.use((query) => ingest(query, linkName, type, pending, message, now, this.hooks));
    }
    return this.use(async (query) => ({
      counted: await repository.recordNotice(query, linkName, type, pending, now.toISOString()),
      stored: false,
    }));
  }

  /** As etapas aplicadas são exatamente as do código. */
  private async matches(): Promise<boolean> {
    const applied = await this.within(OPERATION_MS, readVersions);
    return applied.join() === this.steps.map((step) => step.version).join();
  }

  private within<T>(deadlineMs: number, work: (query: Query) => Promise<T>): Promise<T> {
    return withConnection(this.pool, deadlineMs, this.open, work);
  }

  private async use<T>(work: (query: Query) => Promise<T>): Promise<T> {
    if (!this.ready) throw new StorageUnavailableError();
    try {
      return await this.within(OPERATION_MS, work);
    } catch {
      throw new StorageUnavailableError();
    }
  }

  /** Uma tentativa; falhando, outra em 2 s, sem limite: a causa pode ser corrigida por fora. */
  private async prepare(): Promise<void> {
    try {
      await this.within(PREPARATION_MS, (query) =>
        migrate(query, this.steps, this.config.dataDir),
      );
      this.ready = true;
      this.preparedOnce = true;
      this.preparing = false;
      this.report('storagePrepared', () => log('storagePrepared'));
    } catch (error) {
      if (this.stopped) return;
      this.reportFailure(error);
      this.retry = setTimeout(() => void this.prepare(), RETRY_MS);
    }
  }

  private reportFailure(error: unknown): void {
    if (error instanceof PreparationError) {
      const { reason, step } = error;
      if (reason === 'step') {
        return this.report(`step ${step}`, () => logStorageStepFailure(step as number));
      }
      const message = reason === 'newer-version' ? 'storageNewerVersion' : 'storageLegacy';
      return this.report(message, () => log(message));
    }
    const code = (error as { code?: unknown } | null)?.code;
    const message = CREDENTIAL_CODES.includes(code as string)
      ? 'storageCredentials'
      : 'storageUnreachable';
    this.report(message, () => log(message));
  }

  /** Cada causa é registrada quando muda, não a cada tentativa. */
  private report(cause: string, write: () => void): void {
    if (cause === this.lastReport) return;
    this.lastReport = cause;
    write();
  }
}
