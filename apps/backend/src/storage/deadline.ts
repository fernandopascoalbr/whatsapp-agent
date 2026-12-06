import type { Query } from './migrations/index.js';
import { StorageUnavailableError } from './storage.js';

export interface ClientLike {
  query: Query;
  release(destroy?: boolean): void;
  on(event: string, listener: () => void): unknown;
}

export interface PoolLike {
  connect(): Promise<ClientLike>;
  on(event: string, listener: (client: ClientLike) => void): unknown;
  end(): Promise<void>;
}

/**
 * Executa `work` em uma conexão, com prazo único que inclui obtê-la. Cada instrução só é enviada se
 * o prazo ainda vale: nada fica em fila para ser executado depois. A conexão que estoura o prazo ou
 * falha é destruída, e a obtida tarde demais é descartada sem receber comando.
 *
 * `open` recebe a função que interrompe a operação, para o encerramento do processo.
 */
export function withConnection<T>(
  pool: PoolLike,
  deadlineMs: number,
  open: Set<() => void>,
  work: (query: Query) => Promise<T>,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let client: ClientLike | undefined;
    let settled = false;

    const settle = (destroy: boolean, outcome: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      open.delete(abort);
      client?.release(destroy);
      outcome();
    };
    const abort = () => settle(true, () => reject(new StorageUnavailableError()));
    const timer = setTimeout(abort, deadlineMs);
    open.add(abort);

    const query: Query = async (sql, values) => {
      if (settled || !client) throw new StorageUnavailableError();
      const result = await client.query(sql, values);
      if (settled) throw new StorageUnavailableError();
      return result;
    };

    pool
      .connect()
      .then(async (obtained) => {
        if (settled) return obtained.release(true);
        client = obtained;
        const value = await work(query);
        settle(false, () => resolve(value));
      })
      .catch((error: unknown) => settle(true, () => reject(error)));
  });
}
