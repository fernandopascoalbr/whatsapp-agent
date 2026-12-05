import { Controller, Get, Inject } from '@nestjs/common';
import { STORAGE, type Storage } from '../../storage/index.js';
import { stored } from '../accounts/index.js';

@Controller('api/whatsapp/notices')
export class NoticesController {
  constructor(@Inject(STORAGE) private readonly storage: Storage) {}

  @Get()
  notices() {
    return stored(() => this.storage.readNotices());
  }
}
