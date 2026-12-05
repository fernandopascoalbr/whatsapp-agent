import { type DynamicModule, Module } from '@nestjs/common';
import { type Config, CONFIG } from './config.js';
import { EvolutionClient } from './evolution-client.js';
import { HealthController } from './health.controller.js';

@Module({})
export class AppModule {
  static forRoot(config: Config): DynamicModule {
    return {
      module: AppModule,
      controllers: [HealthController],
      providers: [{ provide: CONFIG, useValue: config }, EvolutionClient],
    };
  }
}
