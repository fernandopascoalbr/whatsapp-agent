import { Module } from '@nestjs/common';
import { OperatorController } from './operator.controller.js';
import { OperatorGuard } from './operator.guard.js';
import { Operator } from './operator.js';

@Module({
  controllers: [OperatorController],
  providers: [Operator, OperatorGuard],
  exports: [Operator, OperatorGuard],
})
export class OperatorModule {}
