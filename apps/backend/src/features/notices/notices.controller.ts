import { Controller, Get, Inject } from '@nestjs/common';
import { STORAGE, type Storage } from '../../storage/index.js';
import { type Access, CurrentAccess, OwnAccount, stored } from '../accounts/index.js';

@OwnAccount()
@Controller('api/whatsapp/notices')
export class NoticesController {
  constructor(@Inject(STORAGE) private readonly storage: Storage) {}

  /** Somente da conexão da conta do acesso. */
  @Get()
  notices(@CurrentAccess() { account }: Access) {
    return stored(() => this.storage.readNotices(account.id));
  }
}
