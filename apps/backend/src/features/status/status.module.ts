import { Module } from '@nestjs/common';
import { EvolutionModule } from '../../integrations/evolution/index.js';
import { HealthController } from './health.controller.js';

@Module({ imports: [EvolutionModule], controllers: [HealthController] })
export class StatusModule {}
