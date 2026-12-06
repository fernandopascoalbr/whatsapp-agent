import { Module } from '@nestjs/common';
import { ConnectionsModule } from '../connections/index.js';
import { NoticesController } from './notices.controller.js';
import { WebhookController } from './webhook.controller.js';

@Module({
  imports: [ConnectionsModule],
  controllers: [NoticesController, WebhookController],
})
export class NoticesModule {}
