import { type DynamicModule, Module } from '@nestjs/common';
import { type Config, CONFIG } from './config.js';
import { EvolutionClient } from './evolution-client.js';
import { HealthController } from './health.controller.js';
import { NoticesController } from './notices.controller.js';
import { NoticesStore } from './notices-store.js';
import { OperatorController } from './operator.controller.js';
import { OperatorGuard } from './operator.guard.js';
import { Operator } from './operator.js';
import { WebhookController } from './webhook.controller.js';
import { WhatsappController } from './whatsapp.controller.js';

@Module({})
export class AppModule {
  static forRoot(config: Config): DynamicModule {
    return {
      module: AppModule,
      controllers: [
        HealthController,
        OperatorController,
        WhatsappController,
        NoticesController,
        WebhookController,
      ],
      providers: [
        { provide: CONFIG, useValue: config },
        { provide: NoticesStore, useValue: new NoticesStore(config.dataDir) },
        EvolutionClient,
        Operator,
        OperatorGuard,
      ],
    };
  }
}
