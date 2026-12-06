import { type DynamicModule, Global, Module } from '@nestjs/common';
import type { Config } from '../shared/config.js';
import { PostgresStorage } from './postgres-storage.js';
import { STORAGE, type Storage } from './storage.js';

/** O armazenamento fica disponível a todas as áreas pelo token `STORAGE`. */
@Global()
@Module({})
export class StorageModule {
  /** `storage` substitui o PostgreSQL nos testes sem Docker. */
  static forRoot(config: Config, storage?: Storage): DynamicModule {
    return {
      module: StorageModule,
      providers: [{ provide: STORAGE, useValue: storage ?? new PostgresStorage(config) }],
      exports: [STORAGE],
    };
  }
}
