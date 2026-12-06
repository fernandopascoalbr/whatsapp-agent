import { Module } from '@nestjs/common';
import { EvolutionModule } from '../../integrations/evolution/index.js';
import { ConnectionLocks } from './connection-locks.js';
import { ConnectionsService } from './connections.service.js';
import { ResidueService } from './residue.service.js';

@Module({
  imports: [EvolutionModule],
  providers: [ConnectionLocks, ConnectionsService, ResidueService],
  exports: [ConnectionsService, ResidueService],
})
export class ConnectionsModule {}
