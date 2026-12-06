import { Injectable } from '@nestjs/common';

export const SEND_LIMIT = 20;
export const SEND_WINDOW_MS = 60_000;

/**
 * Janela deslizante em memória, por conexão (research R8): um só processo, como a trava da 004;
 * reinício zera. Toda chamada entra na janela, inclusive a recusada pelo limite.
 */
@Injectable()
export class SendLimiter {
  /** Relógio injetável nos testes. */
  clock: () => number = Date.now;
  private readonly windows = new Map<string, number[]>();

  /** Registra um envio de `key`; `false` quando já houve 20 no último minuto. */
  allow(key: string): boolean {
    const now = this.clock();
    const recent = (this.windows.get(key) ?? []).filter((at) => at > now - SEND_WINDOW_MS);
    const allowed = recent.length < SEND_LIMIT;
    recent.push(now);
    this.windows.set(key, recent);
    return allowed;
  }
}
