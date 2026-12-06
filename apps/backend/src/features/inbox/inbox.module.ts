import { Module } from '@nestjs/common';
import { EvolutionModule } from '../../integrations/evolution/index.js';
import { InboxController } from './inbox.controller.js';
import { InboxIngestService } from './inbox-ingest.service.js';
import { InboxPurgeService } from './purge.service.js';
import { InboxService } from './inbox.service.js';
import { SendLimiter } from '../../shared/send-limiter.js';
import { SendService } from './send.service.js';

@Module({
  imports: [EvolutionModule],
  controllers: [InboxController],
  providers: [InboxService, SendService, SendLimiter, InboxIngestService, InboxPurgeService],
  exports: [InboxIngestService, InboxPurgeService, SendLimiter],
})
export class InboxModule {}
