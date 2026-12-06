import { Injectable } from '@nestjs/common';

/** Quem espera mais do que isto desiste. Os testes reduzem. */
export const LOCK_LIMITS = { waitMs: 60_000 };

export class LockWaitError extends Error {
  constructor() {
    super('conexão ocupada');
    this.name = 'LockWaitError';
  }
}

/**
 * Uma operação que aciona a integração por conta, em ordem de chegada; contas diferentes não se
 * esperam. Fica em memória porque há um só processo: reiniciando, o que esperava nunca é enviado.
 */
@Injectable()
export class ConnectionLocks {
  /** A chave existe enquanto a trava está tomada; a lista é a fila de quem espera. */
  private readonly queues = new Map<string, (() => void)[]>();

  /** Devolve quem libera. Esgotada a espera, falha e sai da fila: nada é executado depois. */
  acquire(key: string): Promise<() => void> {
    const queue = this.queues.get(key);
    if (!queue) {
      this.queues.set(key, []);
      return Promise.resolve(this.releaser(key));
    }
    return new Promise((resolve, reject) => {
      const enter = () => {
        clearTimeout(timer);
        resolve(this.releaser(key));
      };
      const timer = setTimeout(() => {
        queue.splice(queue.indexOf(enter), 1);
        reject(new LockWaitError());
      }, LOCK_LIMITS.waitMs);
      queue.push(enter);
    });
  }

  /** Quantos pedidos esperam a vez. */
  waiting(key: string): number {
    return this.queues.get(key)?.length ?? 0;
  }

  private releaser(key: string): () => void {
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const next = this.queues.get(key)?.shift();
      if (next) next();
      else this.queues.delete(key);
    };
  }
}
