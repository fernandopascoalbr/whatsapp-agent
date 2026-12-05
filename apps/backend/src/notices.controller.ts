import { Controller, Get, Inject, UseGuards } from '@nestjs/common';
import { NoticesStore } from './notices-store.js';
import { OperatorGuard } from './operator.guard.js';

@Controller('api/whatsapp/notices')
@UseGuards(OperatorGuard)
export class NoticesController {
  constructor(@Inject(NoticesStore) private readonly store: NoticesStore) {}

  @Get()
  notices() {
    return this.store.read();
  }
}
