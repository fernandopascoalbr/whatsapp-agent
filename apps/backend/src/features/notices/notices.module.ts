import { Module } from '@nestjs/common';
import { StorageModule } from '../../storage/index.js';
import { OperatorModule } from '../operator/index.js';
import { NoticesController } from './notices.controller.js';
import { WebhookController } from './webhook.controller.js';

@Module({
  imports: [OperatorModule, StorageModule],
  controllers: [NoticesController, WebhookController],
})
export class NoticesModule {}
