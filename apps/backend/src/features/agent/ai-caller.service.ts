// Chamador real do provedor de IA (FR-008, FR-009): monta o contexto mínimo, abre o token só aqui e devolve
// o resultado como `CallOutcome`. Nada do token, do prompt ou do texto vai a log ou exceção.
import { Inject, Injectable } from '@nestjs/common';
import {
  AI_PROVIDER,
  type AiClient,
  buildContext,
  type ContextMessage,
  DEFAULT_MODELS,
  ProviderError,
} from '../../integrations/ai-provider/index.js';
import type { TokenCipher } from '../../shared/token-cipher.js';
import { type CallOutcome, type CallStart, type ContextRow, STORAGE, type Storage } from '../../storage/index.js';
import { TOKEN_CIPHER } from './tokens.js';
import type { AgentCaller } from './runner.service.js';

/** Na imagem com legenda, o texto guardado é a legenda (FR-007). */
const message = (row: ContextRow): ContextMessage => ({
  at: row.at,
  origin: row.origin,
  kind: row.kind,
  text: row.kind === 'text' ? row.text : null,
  caption: row.kind === 'text' ? null : row.text,
});

@Injectable()
export class AiCaller implements AgentCaller {
  /** Relógio injetável nos testes. */
  clock: () => Date = () => new Date();

  constructor(
    @Inject(STORAGE) private readonly storage: Storage,
    @Inject(AI_PROVIDER) private readonly ai: AiClient,
    @Inject(TOKEN_CIPHER) private readonly cipher: TokenCipher | undefined,
  ) {}

  async call(start: CallStart): Promise<CallOutcome> {
    const token = await this.open(start);
    if (token === undefined) return { ok: false, reason: 'unavailable' };

    const found = await this.storage.inbox.contextMessages(start.triggerMessageId);
    // Mensagem apagada ou selada no intervalo: nada a perguntar ao provedor.
    if (!found) return { ok: false, reason: 'invalid_response' };
    const context = buildContext({
      trigger: message(found.trigger),
      history: found.history.map(message),
      prompt: start.prompt,
    });
    if (!context) return { ok: false, reason: 'invalid_response' };

    try {
      const text = await this.ai.complete(start.provider, {
        token,
        model: start.model ?? DEFAULT_MODELS[start.provider],
        system: context.system,
        turns: context.turns,
      });
      return { ok: true, text };
    } catch (error) {
      if (error instanceof ProviderError) return { ok: false, reason: error.reason };
      throw error;
    }
  }

  /** Token ilegível (chave ausente ou trocada): pausa o agente por `token_unreadable` (R8) e não chama. */
  private async open(start: CallStart): Promise<string | undefined> {
    const secret = await this.storage.agent.credentials.find(start.accountId, start.provider);
    // Token removido no intervalo: a regra (`no_token`) cancela na segunda checagem; nada a pausar.
    if (secret === undefined) return undefined;
    if (this.cipher) {
      try {
        return this.cipher.open(secret, start.accountId, start.provider);
      } catch {
        // cai na pausa abaixo
      }
    }
    await this.storage.agent.credentials.markUnreadable(start.accountId, start.provider, this.clock());
    return undefined;
  }
}
