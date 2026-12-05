import { Module } from '@nestjs/common';
import { EvolutionModule } from '../../integrations/evolution/index.js';
import { OperatorModule } from '../operator/index.js';
import { WhatsappController } from './whatsapp.controller.js';

@Module({ imports: [EvolutionModule, OperatorModule], controllers: [WhatsappController] })
export class SessionModule {}
