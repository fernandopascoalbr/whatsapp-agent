import { Body, Controller, Get, HttpCode, Inject, Post, Put } from '@nestjs/common';
import { CurrentAccess } from './access.guard.js';
import type { Access } from './access.service.js';
import { ManagementService } from './management.service.js';

const fields = (body: unknown) => (body ?? {}) as Record<string, unknown>;

/** Sem decorador de acesso: somente o administrador. O nome vai no corpo, nunca na URL. */
@Controller('api/accounts')
export class AccountsController {
  constructor(@Inject(ManagementService) private readonly accounts: ManagementService) {}

  @Get()
  async list() {
    return { accounts: await this.accounts.list() };
  }

  @Post()
  @HttpCode(201)
  async create(@Body() body: unknown) {
    const { name, password } = fields(body);
    await this.accounts.create(name, password);
  }

  @Put('status')
  @HttpCode(204)
  async setStatus(@Body() body: unknown) {
    const { name, status } = fields(body);
    await this.accounts.setStatus(name, status);
  }

  @Put('password')
  @HttpCode(204)
  async resetPassword(@CurrentAccess() access: Access, @Body() body: unknown) {
    const { name, password } = fields(body);
    await this.accounts.resetPassword(access, name, password);
  }
}
