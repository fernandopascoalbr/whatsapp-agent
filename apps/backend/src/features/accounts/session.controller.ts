import { Body, Controller, Delete, Get, HttpCode, Inject, Post, Put, Res } from '@nestjs/common';
import type { Response } from 'express';
import { COOKIE, CurrentAccess, Public, SignedIn, WithoutScreenAccount } from './access.guard.js';
import { type Access, ACCESS_SECONDS, AccessService, identity } from './access.service.js';

// Sem `Secure`: o acesso é HTTP, somente em loopback (research R10 da 001).
const cookie = (value: string, maxAge: number) =>
  `${COOKIE}=${value}; HttpOnly; SameSite=Strict; Path=/api; Max-Age=${maxAge}`;

@Controller('api/session')
export class SessionController {
  constructor(@Inject(AccessService) private readonly accesses: AccessService) {}

  @Post()
  @Public()
  @HttpCode(200)
  async login(@Body() body: unknown, @Res({ passthrough: true }) response: Response) {
    const { name, password } = (body ?? {}) as Record<string, unknown>;
    const { token, account } = await this.accesses.login(name, password);
    response.setHeader('Set-Cookie', cookie(token, ACCESS_SECONDS));
    return identity(account);
  }

  @Get()
  @SignedIn()
  @WithoutScreenAccount()
  current(@CurrentAccess() access: Access) {
    return identity(access.account);
  }

  @Put('password')
  @SignedIn()
  @HttpCode(204)
  async changePassword(@CurrentAccess() access: Access, @Body() body: unknown) {
    const { currentPassword, newPassword } = (body ?? {}) as Record<string, unknown>;
    await this.accesses.changePassword(access, currentPassword, newPassword);
  }

  @Delete()
  @SignedIn()
  @HttpCode(204)
  async logout(@CurrentAccess() access: Access, @Res({ passthrough: true }) response: Response) {
    await this.accesses.end(access);
    response.setHeader('Set-Cookie', cookie('', 0));
  }
}
