import { Module } from '@nestjs/common';
import { EvolutionModule } from '../../integrations/evolution/index.js';
import { ConnectionLocks } from './connection-locks.js';
import { ConnectionsService } from './connections.service.js';

@Module({
  imports: [EvolutionModule],
  providers: [ConnectionLocks, ConnectionsService],
  exports: [ConnectionsService],
})
export class ConnectionsModule {}
