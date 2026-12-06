import { Body, Controller, Delete, Get, HttpCode, Inject, Post } from '@nestjs/common';
import { type Access, CurrentAccess, OwnAccount, stored } from '../accounts/index.js';
import { ConnectionsService } from '../connections/index.js';

/** Sessão de WhatsApp da conta do acesso; nenhuma rota recebe conta ou conexão. */
@OwnAccount()
@Controller('api/whatsapp/session')
export class WhatsappController {
  constructor(@Inject(ConnectionsService) private readonly connections: ConnectionsService) {}

  @Get()
  async state(@CurrentAccess() { account }: Access) {
    return { state: await stored(() => this.connections.state(account.id)) };
  }

  @Post('pairing')
  @HttpCode(200)
  pair(@CurrentAccess() access: Access, @Body() body: unknown) {
    // Corpo opcional: só um inteiro vale como versão do aceite; qualquer outra coisa é ignorada.
    const version = (body as { inboxVersion?: unknown } | null | undefined)?.inboxVersion;
    const accept = typeof version === 'number' && Number.isInteger(version) ? version : undefined;
    return stored(() => this.connections.pair(access, accept));
  }

  @Delete()
  @HttpCode(204)
  disconnect(@CurrentAccess() access: Access): Promise<void> {
    return stored(() => this.connections.disconnect(access));
  }
}
