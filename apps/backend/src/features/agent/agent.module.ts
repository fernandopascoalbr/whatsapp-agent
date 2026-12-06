import { Module } from '@nestjs/common';
import { AI_PROVIDER, createAiProvider } from '../../integrations/ai-provider/index.js';
import { type Config, CONFIG } from '../../shared/config.js';

/** `AI_PROVIDER`: URL base fixa; as variáveis opcionais da configuração valem só quando definidas. */
@Module({
  providers: [
    {
      provide: AI_PROVIDER,
      inject: [CONFIG],
      useFactory: (config: Config) =>
        createAiProvider({ anthropicBaseUrl: config.anthropicBaseUrl, openaiBaseUrl: config.openaiBaseUrl }),
    },
  ],
  exports: [AI_PROVIDER],
})
export class AgentModule {}
