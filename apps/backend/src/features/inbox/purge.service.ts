// Descarte periódico do conteúdo da caixa de entrada (research R12): na subida e a cada 60 s.
import { Inject, Injectable } from '@nestjs/common';
import { log } from '../../shared/log.js';
import { STORAGE, type Storage, StorageUnavailableError } from '../../storage/index.js';

const INTERVAL_MS = 60_000;

@Injectable()
export class InboxPurgeService {
  private timer: NodeJS.Timeout | undefined;
  private running = false;

  constructor(@Inject(STORAGE) private readonly storage: Storage) {}

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.sweep(), INTERVAL_MS);
    void this.sweep();
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  /** Repete o passo até esgotar; não se sobrepõe a outro. Sem armazenamento, tenta na volta seguinte. */
  async sweep(now: () => Date = () => new Date()): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      while ((await this.storage.inbox.purge(now())) > 0);
    } catch (error) {
      if (!(error instanceof StorageUnavailableError)) log('unexpectedError');
    } finally {
      this.running = false;
    }
  }
}
