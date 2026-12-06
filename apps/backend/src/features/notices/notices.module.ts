import { Module } from '@nestjs/common';
import { NoticesController } from './notices.controller.js';
import { WebhookController } from './webhook.controller.js';

@Module({
  controllers: [NoticesController, WebhookController],
})
export class NoticesModule {}
