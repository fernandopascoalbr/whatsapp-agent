import { type DynamicModule, Module } from '@nestjs/common';
import { NoticesModule } from './features/notices/index.js';
import { OperatorModule } from './features/operator/index.js';
import { SessionModule } from './features/session/index.js';
import { StatusModule } from './features/status/index.js';
import { ConfigModule } from './shared/config.module.js';
import type { Config } from './shared/config.js';
import { type Storage, StorageModule } from './storage/index.js';

@Module({})
export class AppModule {
  /** `storage` substitui o armazenamento real nos testes sem Docker. */
  static forRoot(config: Config, storage?: Storage): DynamicModule {
    return {
      module: AppModule,
      imports: [
        ConfigModule.forRoot(config),
        StorageModule.forRoot(config, storage),
        StatusModule,
        OperatorModule,
        SessionModule,
        NoticesModule,
      ],
    };
  }
}
