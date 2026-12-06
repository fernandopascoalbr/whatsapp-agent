/** Interface do armazenamento da aplicação (contracts/storage.md). */
import type { AccountStore } from './accounts.js';

/** Conjunto fechado: nenhum texto vindo do aviso é gravado (data-model). */
export const NOTICE_TYPES = ['messages.upsert', 'connection.update', 'other'] as const;

export type NoticeType = (typeof NOTICE_TYPES)[number];

export interface Notices {
  total: number;
  lastReceivedAt: string | null;
  types: Partial<Record<NoticeType, { count: number; lastReceivedAt: string }>>;
}

/** Token de injeção do armazenamento. */
export const STORAGE = Symbol('storage');

export interface Storage {
  /** Inicia a preparação em segundo plano. */
  start(): void;
  /**
   * Para os comandos do administrador: libera o uso somente se o armazenamento responde e está na
   * versão do código. Não aplica etapas nem repete.
   */
  openPrepared(): Promise<boolean>;
  /** Encerra a repetição e as conexões. */
  stop(): Promise<void>;
  /** Já foi preparado desde o início do processo. */
  isPrepared(): boolean;
  /** Preparado e com a versão esperada consultada dentro do prazo. */
  isAvailable(): Promise<boolean>;
  readNotices(): Promise<Notices>;
  recordNotice(event: string): Promise<void>;
  readonly accounts: AccountStore;
}

/** Falha sem detalhes de propósito: o erro do banco pode citar endereços e valores. */
export class StorageUnavailableError extends Error {
  constructor() {
    super('armazenamento indisponível');
    this.name = 'StorageUnavailableError';
  }
}
