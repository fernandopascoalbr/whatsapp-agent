import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConnectionsModule } from '../connections/index.js';
import { AccountsController } from './accounts.controller.js';
import { AccessGuard } from './access.guard.js';
import { AccessService } from './access.service.js';
import { ManagementService } from './management.service.js';
import { PurgeService } from './purge.service.js';
import { SessionController } from './session.controller.js';

/** A guarda é global: vale para as rotas de todas as áreas. */
@Module({
  imports: [ConnectionsModule],
  controllers: [SessionController, AccountsController],
  providers: [
    AccessService,
    ManagementService,
    PurgeService,
    { provide: APP_GUARD, useClass: AccessGuard },
  ],
})
export class AccountsModule {}
