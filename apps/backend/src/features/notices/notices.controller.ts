import { Controller, Get, Inject, UseGuards } from '@nestjs/common';
import { STORAGE, type Storage } from '../../storage/index.js';
import { OperatorGuard } from '../operator/index.js';
import { stored } from './stored.js';

@Controller('api/whatsapp/notices')
@UseGuards(OperatorGuard)
export class NoticesController {
  constructor(@Inject(STORAGE) private readonly storage: Storage) {}

  @Get()
  notices() {
    return stored(() => this.storage.readNotices());
  }
}
