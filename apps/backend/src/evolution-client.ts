import { Inject, Injectable } from '@nestjs/common';
import { type Config, CONFIG } from './config.js';

export type Availability = 'available' | 'unauthenticated' | 'unavailable';

/**
 * Único ponto que usa a chave da Evolution (contracts/evolution.md). Respostas e erros dela nunca
 * são repassados nem registrados em log.
 */
@Injectable()
export class EvolutionClient {
  constructor(@Inject(CONFIG) private readonly config: Config) {}

  async checkAvailability(): Promise<Availability> {
    try {
      const response = await this.request('GET', '/instance/fetchInstances', 3000);
      await response.body?.cancel();
      if (response.ok) return 'available';
      if (response.status === 401 || response.status === 403) return 'unauthenticated';
      return 'unavailable';
    } catch {
      return 'unavailable';
    }
  }

  private request(method: string, path: string, timeoutMs: number): Promise<Response> {
    return fetch(new URL(path, this.config.evolutionBaseUrl), {
      method,
      headers: { apikey: this.config.evolutionApiKey },
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });
  }
}
