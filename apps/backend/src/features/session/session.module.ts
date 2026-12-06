import { Module } from '@nestjs/common';
import { ConnectionsModule } from '../connections/index.js';
import { WhatsappController } from './whatsapp.controller.js';

@Module({ imports: [ConnectionsModule], controllers: [WhatsappController] })
export class SessionModule {}
