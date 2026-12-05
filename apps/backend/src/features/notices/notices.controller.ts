import { Controller, Get, Inject, UseGuards } from '@nestjs/common';
import { NoticesStore } from '../../storage/index.js';
import { OperatorGuard } from '../operator/index.js';

@Controller('api/whatsapp/notices')
@UseGuards(OperatorGuard)
export class NoticesController {
  constructor(@Inject(NoticesStore) private readonly store: NoticesStore) {}

  @Get()
  notices() {
    return this.store.read();
  }
}
