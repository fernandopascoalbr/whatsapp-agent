import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Put, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { type Access, CurrentAccess, OwnAccount, stored } from '../accounts/index.js';
import { InboxService } from './inbox.service.js';
import { SendService } from './send.service.js';

@OwnAccount()
@Controller('api/inbox')
export class InboxController {
  constructor(
    @Inject(InboxService) private readonly inbox: InboxService,
    @Inject(SendService) private readonly sending: SendService,
  ) {}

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

  @Put('retention')
  @HttpCode(204)
  retention(@CurrentAccess() access: Access, @Body() body: unknown): Promise<void> {
    return stored(() => this.inbox.setRetention(access, body));
  }

  @Delete('history')
  @HttpCode(204)
  erase(@CurrentAccess() access: Access, @Body() body: unknown): Promise<void> {
    return stored(() => this.inbox.erase(access, body));
  }

  @Get('conversations')
  conversations(@CurrentAccess() { account }: Access, @Query() query: object) {
    return stored(() => this.inbox.conversations(account.id, query));
  }

  @Get('conversations/:id/messages')
  messages(@CurrentAccess() { account }: Access, @Param('id') id: string, @Query() query: object) {
    return stored(() => this.inbox.messages(account.id, id, query));
  }

  @Post('conversations/:id/messages')
  @HttpCode(200)
  send(@CurrentAccess() access: Access, @Param('id') id: string, @Body() body: unknown) {
    return stored(() => this.sending.send(access, id, body));
  }

  @Get('contacts')
  contacts(@CurrentAccess() { account }: Access, @Query() query: object) {
    return stored(() => this.inbox.contacts(account.id, query));
  }

  @Put('contacts/:id/manual')
  @HttpCode(204)
  mark(@CurrentAccess() access: Access, @Param('id') id: string): Promise<void> {
    return stored(() => this.inbox.setManual(access, id, true));
  }

  @Delete('contacts/:id/manual')
  @HttpCode(204)
  unmark(@CurrentAccess() access: Access, @Param('id') id: string): Promise<void> {
    return stored(() => this.inbox.setManual(access, id, false));
  }

  @Get('media')
  media(@CurrentAccess() { account }: Access, @Query() query: { kind?: unknown }) {
    return stored(() => this.inbox.media(account.id, query));
  }

  @Get('images/:id')
  async image(@CurrentAccess() { account }: Access, @Param('id') id: string, @Res() response: Response) {
    const { mime, data } = await stored(() => this.inbox.image(account.id, id));
    response
      .status(200)
      .set({
        'Content-Type': mime,
        'X-Content-Type-Options': 'nosniff',
        'Content-Disposition': 'inline; filename="image"',
        'Content-Security-Policy': "default-src 'none'; sandbox",
        'Cache-Control': 'no-store',
      })
      .send(data);
  }
}
