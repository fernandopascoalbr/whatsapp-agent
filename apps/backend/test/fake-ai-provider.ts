// Provedor de IA simulado (contracts/provider.md, "Simulação"). Somente dados sintéticos.
import type { AiClient, CompleteRequest, ProviderFailure } from '../src/integrations/ai-provider/index.js';
import { ProviderError } from '../src/integrations/ai-provider/index.js';
import type { AiProvider as ProviderName } from '../src/storage/index.js';

export interface ReceivedCall {
  provider: ProviderName;
  request: CompleteRequest;
}

export class FakeAiProvider implements AiClient {
  /** Texto devolvido por `complete`. */
  reply = 'Resposta sintética.';
  /** Quando definido, `complete` lança este erro. */
  failure: ProviderFailure | null = null;
  /** Quando definido, `validate` lança este erro. */
  validateFailure: ProviderFailure | null = null;
  /** Quando definida, `complete` espera esta promessa antes de responder. */
  gate: Promise<void> | null = null;
  readonly received: ReceivedCall[] = [];
  readonly validated: { provider: ProviderName; token: string }[] = [];

  get calls(): number {
    return this.received.length;
  }

  /** Tudo o que foi entregue ao provedor, em um único texto (para procurar sentinelas). */
  get everything(): string {
    return JSON.stringify(this.received);
  }

  async validate(provider: ProviderName, token: string): Promise<void> {
    this.validated.push({ provider, token });
    if (this.validateFailure) throw new ProviderError(this.validateFailure);
  }

  async complete(provider: ProviderName, request: CompleteRequest): Promise<string> {
    this.received.push({ provider, request });
    if (this.gate) await this.gate;
    if (this.failure) throw new ProviderError(this.failure);
    return this.reply;
  }
}
