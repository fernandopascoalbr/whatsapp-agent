import { Module } from '@nestjs/common';
import { EvolutionModule } from '../../integrations/evolution/index.js';
import { InboxController } from './inbox.controller.js';
import { InboxIngestService } from './inbox-ingest.service.js';
import { InboxService } from './inbox.service.js';

@Module({
  imports: [EvolutionModule],
  controllers: [InboxController],
  providers: [InboxService, InboxIngestService],
  exports: [InboxIngestService],
})
export class InboxModule {}
