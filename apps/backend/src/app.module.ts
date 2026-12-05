import { type DynamicModule, Module } from '@nestjs/common';
import { NoticesModule } from './features/notices/index.js';
import { OperatorModule } from './features/operator/index.js';
import { SessionModule } from './features/session/index.js';
import { StatusModule } from './features/status/index.js';
import { ConfigModule } from './shared/config.module.js';
import type { Config } from './shared/config.js';

@Module({})
export class AppModule {
  static forRoot(config: Config): DynamicModule {
    return {
      module: AppModule,
      imports: [ConfigModule.forRoot(config), StatusModule, OperatorModule, SessionModule, NoticesModule],
    };
  }
}
