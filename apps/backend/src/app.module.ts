import { type DynamicModule, Module } from '@nestjs/common';
import { type Config, CONFIG } from './config.js';
import { EvolutionClient } from './evolution-client.js';
import { HealthController } from './health.controller.js';
import { OperatorController } from './operator.controller.js';
import { OperatorGuard } from './operator.guard.js';
import { Operator } from './operator.js';

@Module({})
export class AppModule {
  static forRoot(config: Config): DynamicModule {
    return {
      module: AppModule,
      controllers: [HealthController, OperatorController],
      providers: [{ provide: CONFIG, useValue: config }, EvolutionClient, Operator, OperatorGuard],
    };
  }
}
