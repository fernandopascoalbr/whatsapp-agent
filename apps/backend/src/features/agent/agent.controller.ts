import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Put, Query } from '@nestjs/common';
import { type Access, CurrentAccess, OwnAccount, stored } from '../accounts/index.js';
import { AgentService } from './agent.service.js';
import { RecordsService } from './records.service.js';
import { CredentialsService, providerOf } from './credentials.service.js';

/** Rotas do agente (contracts/http-api.md): a conta vem sempre do acesso, nunca do caminho ou do corpo. */
@OwnAccount()
@Controller('api/agent')
export class AgentController {
  constructor(
    @Inject(AgentService) private readonly agent: AgentService,
    @Inject(CredentialsService) private readonly credentials: CredentialsService,
    @Inject(RecordsService) private readonly records: RecordsService,
  ) {}

  @Get()
  overview(@CurrentAccess() { account }: Access) {
    return stored(() => this.agent.overview(account.id));
  }

  @Put()
  @HttpCode(204)
  save(@CurrentAccess() access: Access, @Body() body: unknown): Promise<void> {
    return stored(() => this.agent.save(access, body));
  }

  @Post('accept')
  @HttpCode(204)
  accept(@CurrentAccess() access: Access, @Body() body: unknown): Promise<void> {
    const version = (body as { version?: unknown } | null | undefined)?.version;
    return stored(() => this.agent.accept(access, version));
  }

  @Post('resume')
  @HttpCode(204)
  resume(@CurrentAccess() access: Access): Promise<void> {
    return stored(() => this.agent.resume(access));
  }

  @Get('credentials')
  list(@CurrentAccess() { account }: Access) {
    return stored(() => this.credentials.list(account.id));
  }

  @Put('credentials/:provider')
  @HttpCode(204)
  saveCredential(
    @CurrentAccess() access: Access,
    @Param('provider') provider: string,
    @Body() body: unknown,
  ): Promise<void> {
    const name = providerOf(provider);
    return stored(() => this.credentials.save(access, name, body));
  }

  @Delete('credentials/:provider')
  @HttpCode(204)
  removeCredential(@CurrentAccess() access: Access, @Param('provider') provider: string): Promise<void> {
    const name = providerOf(provider);
    return stored(() => this.credentials.remove(access, name));
  }

  @Get('drafts')
  drafts(@CurrentAccess() { account }: Access, @Query() query: object) {
    return stored(() => this.records.list(account.id, query));
  }

  @Post('drafts/:id/approve')
  @HttpCode(200)
  approve(@CurrentAccess() { account }: Access, @Param('id') id: string, @Body() body: unknown) {
    return stored(() => this.records.approve(account.id, id, body));
  }

  @Post('drafts/:id/reject')
  @HttpCode(204)
  reject(@CurrentAccess() access: Access, @Param('id') id: string): Promise<void> {
    return stored(() => this.records.reject(access, id));
  }

  @Get('runs')
  runs(@CurrentAccess() { account }: Access, @Query() query: object) {
    return stored(() => this.records.runs(account.id, query));
  }
}
