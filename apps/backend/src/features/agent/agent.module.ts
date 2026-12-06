import { Module } from '@nestjs/common';
import { EvolutionModule } from '../../integrations/evolution/index.js';
import { AI_PROVIDER, createAiProvider } from '../../integrations/ai-provider/index.js';
import { type Config, CONFIG } from '../../shared/config.js';
import { createTokenCipher } from '../../shared/token-cipher.js';
import { InboxModule } from '../inbox/index.js';
import { AgentController } from './agent.controller.js';
import { AgentService } from './agent.service.js';
import { CredentialsService } from './credentials.service.js';
import { DraftsService } from './drafts.service.js';
import { TOKEN_CIPHER } from './tokens.js';

/**
 * `AI_PROVIDER`: URL base fixa; as variáveis opcionais da configuração valem só quando definidas.
 * `TOKEN_CIPHER`: indefinida sem `AI_TOKEN_KEY` (o backend sobe; salvar token responde `AI_KEY_MISSING`).
 * `AgentRunner` e o chamador real do provedor entram na Fase 6.
 */
@Module({
  imports: [EvolutionModule, InboxModule],
  controllers: [AgentController],
  providers: [
    {
      provide: AI_PROVIDER,
      inject: [CONFIG],
      useFactory: (config: Config) =>
        createAiProvider({ anthropicBaseUrl: config.anthropicBaseUrl, openaiBaseUrl: config.openaiBaseUrl }),
    },
    {
      provide: TOKEN_CIPHER,
      inject: [CONFIG],
      useFactory: (config: Config) => (config.aiTokenKey ? createTokenCipher(config.aiTokenKey) : undefined),
    },
    CredentialsService,
    AgentService,
    DraftsService,
  ],
  exports: [AI_PROVIDER, TOKEN_CIPHER, DraftsService],
})
export class AgentModule {}
