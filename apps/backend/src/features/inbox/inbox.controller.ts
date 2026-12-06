import { Body, Controller, Get, HttpCode, Inject, Post } from '@nestjs/common';
import { type Access, CurrentAccess, OwnAccount, stored } from '../accounts/index.js';
import { InboxService } from './inbox.service.js';

@OwnAccount()
@Controller('api/inbox')
export class InboxController {
  constructor(@Inject(InboxService) private readonly inbox: InboxService) {}

  @Get()
  overview(@CurrentAccess() { account }: Access) {
    return stored(() => this.inbox.overview(account.id));
  }

  @Post('accept')
  @HttpCode(204)
  accept(@CurrentAccess() access: Access, @Body() body: unknown): Promise<void> {
    const version = (body as { version?: unknown } | null | undefined)?.version;
    return stored(() => this.inbox.accept(access, version));
  }
}
