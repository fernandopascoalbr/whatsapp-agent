import { type DynamicModule, Global, Module } from '@nestjs/common';
import { type Config, CONFIG } from './config.js';

/** A configuração já lida fica disponível a todos os módulos pelo token `CONFIG`. */
@Global()
@Module({})
export class ConfigModule {
  static forRoot(config: Config): DynamicModule {
    return {
      module: ConfigModule,
      providers: [{ provide: CONFIG, useValue: config }],
      exports: [CONFIG],
    };
  }
}
