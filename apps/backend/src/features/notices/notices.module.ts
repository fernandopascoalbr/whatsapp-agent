import { Module } from '@nestjs/common';
import { OperatorModule } from '../operator/index.js';
import { NoticesController } from './notices.controller.js';
import { WebhookController } from './webhook.controller.js';

@Module({
  imports: [OperatorModule],
  controllers: [NoticesController, WebhookController],
})
export class NoticesModule {}
