// Descarte periódico (FR-020): acessos expirados e controles de tentativas sem efeito. O que é
// encerrado antes do prazo é apagado na hora, por quem encerra.
import { Inject, Injectable } from '@nestjs/common';
import { log } from '../../shared/log.js';
import { STORAGE, type Storage, StorageUnavailableError } from '../../storage/index.js';

const INTERVAL_MS = 60_000;

@Injectable()
export class PurgeService {
  private timer: NodeJS.Timeout | undefined;

  constructor(@Inject(STORAGE) private readonly storage: Storage) {}

  /** Apaga agora e repete a cada intervalo, até `stop`. */
  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.purge(), INTERVAL_MS);
    void this.purge();
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  /** Sem armazenamento não há o que fazer: a próxima repetição tenta de novo. */
  private async purge(): Promise<void> {
    try {
      await this.storage.accounts.purgeExpired(new Date());
    } catch (error) {
      if (!(error instanceof StorageUnavailableError)) log('unexpectedError');
    }
  }
}
