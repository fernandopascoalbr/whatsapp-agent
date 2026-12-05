import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AccessGuard } from './access.guard.js';
import { AccessService } from './access.service.js';
import { SessionController } from './session.controller.js';

/** A guarda é global: vale para as rotas de todas as áreas. */
@Module({
  controllers: [SessionController],
  providers: [AccessService, { provide: APP_GUARD, useClass: AccessGuard }],
})
export class AccountsModule {}
