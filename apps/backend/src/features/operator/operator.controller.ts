import { Body, Controller, Delete, Get, HttpCode, Inject, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { COOKIE, OperatorGuard, sessionToken } from './operator.guard.js';
import { Operator, SESSION_SECONDS } from './operator.js';
import { ApiException } from '../../shared/safe-exception.filter.js';

// Sem `Secure`: o acesso é HTTP, somente em loopback (research R10).
const cookie = (value: string, maxAge: number) =>
  `${COOKIE}=${value}; HttpOnly; SameSite=Strict; Path=/api; Max-Age=${maxAge}`;

@Controller('api/operator/session')
export class OperatorController {
  constructor(@Inject(Operator) private readonly operator: Operator) {}

  @Post()
  @HttpCode(204)
  login(@Body() body: unknown, @Res({ passthrough: true }) response: Response): void {
    const token = this.operator.login((body as { secret?: unknown } | undefined)?.secret);
    if (!token) throw new ApiException(401, 'INVALID_CREDENTIALS');
    response.setHeader('Set-Cookie', cookie(token, SESSION_SECONDS));
  }

  @Get()
  @HttpCode(204)
  @UseGuards(OperatorGuard)
  check(): void {}

  @Delete()
  @HttpCode(204)
  @UseGuards(OperatorGuard)
  logout(@Req() request: Request, @Res({ passthrough: true }) response: Response): void {
    this.operator.logout(sessionToken(request));
    response.setHeader('Set-Cookie', cookie('', 0));
  }
}
