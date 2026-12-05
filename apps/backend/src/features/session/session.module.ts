import { Module } from '@nestjs/common';
import { EvolutionModule } from '../../integrations/evolution/index.js';
import { WhatsappController } from './whatsapp.controller.js';

@Module({ imports: [EvolutionModule], controllers: [WhatsappController] })
export class SessionModule {}
