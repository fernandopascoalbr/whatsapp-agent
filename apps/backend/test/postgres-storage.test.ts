import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PostgresStorage } from '../src/storage/postgres-storage.js';
import { StorageUnavailableError } from '../src/storage/storage.js';
import { loadConfig } from '../src/shared/config.js';
import { captureOutput, type Capture } from './capture-output.js';
import { type Answer, FakePool, rows, upToDate } from './fake-pg.js';
import { testEnv } from './test-env.js';

const never = () => new Promise<never>(() => {});

/** Resposta que o teste entrega quando quiser. */
function later() {
  let answer = () => {};
  const promise = new Promise<Answer>((resolve) => (answer = () => resolve({ rows: [] })));
  return { promise, answer };
}

const after = (ms: number, answer: Answer = { rows: [] }) =>
  new Promise<Answer>((resolve) => setTimeout(() => resolve(answer), ms));

describe('armazenamento sobre o PostgreSQL: prazos (pg e relógio falsos)', () => {
  let pool: FakePool;
  let storage: PostgresStorage;
  let capture: Capture;

  beforeEach(() => {
    vi.useFakeTimers();
    capture = captureOutput();
    pool = new FakePool();
    storage = new PostgresStorage(loadConfig(testEnv()), { createPool: () => pool });
  });

  afterEach(async () => {
    await storage.stop();
    capture.restore();
    vi.useRealTimers();
  });

  const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms);

  async function prepared() {
    storage.start();
    await advance(0);
    expect(storage.isPrepared()).toBe(true);
    pool.sent = [];
  }

  /** Acompanha o desfecho sem deixar rejeição sem tratamento. */
  function track(operation: Promise<unknown>) {
    const result = { done: false, error: undefined as unknown, value: undefined as unknown };
    operation.then(
      (value) => Object.assign(result, { done: true, value }),
      (error: unknown) => Object.assign(result, { done: true, error }),
    );
    return result;
  }

  async function expectDeadline(result: ReturnType<typeof track>) {
    await advance(3499);
    expect(result.done).toBe(false);
    await advance(1);
    expect(result.done).toBe(true);
    expect(result.error).toBeInstanceOf(StorageUnavailableError);
  }

  it('não preparado recusa na hora, sem consultar', async () => {
    await expect(storage.readNotices()).rejects.toBeInstanceOf(StorageUnavailableError);
    await expect(storage.recordNotice('messages.upsert')).rejects.toBeInstanceOf(
      StorageUnavailableError,
    );
    expect(await storage.isAvailable()).toBe(false);
    expect(pool.attempts).toBe(0);
  });

  it('resposta aos 3,0 s é sucesso', async () => {
    await prepared();
    const at = new Date('2026-01-01T12:00:00.000Z');
    pool.respond = () => after(3000, { rows: [{ type: 'other', count: '2', last_received_at: at }] });
    const result = track(storage.readNotices());
    await advance(3000);
    expect(result.error).toBeUndefined();
    expect(result.value).toEqual({
      total: 2,
      lastReceivedAt: at.toISOString(),
      types: { other: { count: 2, lastReceivedAt: at.toISOString() } },
    });
  });

  it('gravação lenta, mas dentro do prazo, é confirmada', async () => {
    await prepared();
    pool.respond = () => after(1000);
    const result = track(storage.recordNotice('messages.upsert'));
    await advance(3000);
    expect(result).toMatchObject({ done: true, error: undefined });
    expect(pool.sent.map((sql) => sql.split(' ')[0])).toEqual(['BEGIN', 'INSERT', 'COMMIT']);
  });

  it('sem resposta, falha em 3,5 s e a conexão é destruída', async () => {
    await prepared();
    pool.respond = never;
    await expectDeadline(track(storage.readNotices()));
    expect(pool.clients[0]?.released.at(-1)).toBe(true);
  });

  it('se o BEGIN trava, a gravação nunca é enviada, nem depois', async () => {
    await prepared();
    const begin = later();
    pool.respond = () => begin.promise;
    await expectDeadline(track(storage.recordNotice('messages.upsert')));
    begin.answer();
    await advance(60_000);
    expect(pool.sent).toEqual(['BEGIN']);
  });

  it('se a soma trava, o COMMIT nunca é enviado', async () => {
    await prepared();
    const insert = later();
    pool.respond = (sql) => (sql.startsWith('INSERT') ? insert.promise : rows());
    await expectDeadline(track(storage.recordNotice('messages.upsert')));
    insert.answer();
    await advance(60_000);
    expect(pool.sent.map((sql) => sql.split(' ')[0])).toEqual(['BEGIN', 'INSERT']);
    expect(pool.clients[0]?.released.at(-1)).toBe(true);
  });

  it('conexão obtida depois do prazo é descartada sem receber comando', async () => {
    await prepared();
    pool.idle = [];
    const known = pool.clients.length;
    pool.connecting = () => new Promise((resolve) => setTimeout(resolve, 5000));
    await expectDeadline(track(storage.recordNotice('messages.upsert')));
    await advance(2000);
    expect(pool.clients.length).toBe(known + 1);
    expect(pool.clients.at(-1)?.sent).toEqual([]);
    expect(pool.clients.at(-1)?.released).toEqual([true]);
  });

  it('um tipo fora do conjunto fechado é gravado como other: o texto recebido não vai ao banco', async () => {
    await prepared();
    const values: unknown[] = [];
    pool.respond = (_sql, given) => {
      values.push(...(given ?? []));
      return rows();
    };
    await storage.recordNotice('SENTINELA.evento');
    expect(values[0]).toBe('other');
    expect(JSON.stringify(values)).not.toContain('SENTINELA');
  });

  it('erro do banco vira indisponibilidade, destrói a conexão e não vai para o log', async () => {
    await prepared();
    capture.restore();
    capture = captureOutput();
    pool.respond = () => Promise.reject(new Error('SENTINELA falha com valores'));
    const error = await storage.readNotices().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(StorageUnavailableError);
    expect(String((error as Error).message)).not.toContain('SENTINELA');
    expect(pool.clients[0]?.released.at(-1)).toBe(true);
    expect(capture.text()).toBe('');
  });

  it('evento error do pool e da conexão não vira exceção', async () => {
    await prepared();
    expect(() => pool.emit('error', new Error('SENTINELA'))).not.toThrow();
    expect(() => pool.clients[0]?.emit('error', new Error('SENTINELA'))).not.toThrow();
    expect(capture.text()).not.toContain('SENTINELA');
  });

  it('versão divergente depois de preparado: indisponível, sem uso, e a preparação recomeça', async () => {
    await prepared();
    expect(await storage.isAvailable()).toBe(true);
    pool.respond = (sql) =>
      /FROM schema_migration/.test(sql)
        ? rows({ version: 1 }, { version: 2 }, { version: 3 }, { version: 99 })
        : rows();
    expect(await storage.isAvailable()).toBe(false);
    expect(storage.isPrepared()).toBe(true);
    pool.sent = [];
    await expect(storage.recordNotice('other')).rejects.toBeInstanceOf(StorageUnavailableError);
    expect(pool.sent.filter((sql) => sql.startsWith('INSERT'))).toEqual([]);
    pool.respond = upToDate;
    await advance(2000);
    expect(await storage.isAvailable()).toBe(true);
  });

  it('indisponibilidade posterior não desfaz o preparado', async () => {
    await prepared();
    pool.respond = never;
    const result = track(storage.isAvailable());
    await advance(3500);
    expect(result.value).toBe(false);
    expect(storage.isPrepared()).toBe(true);
    pool.respond = upToDate;
    expect(await storage.isAvailable()).toBe(true);
  });
});

describe('conexão dos comandos: confere a versão sem aplicar etapas (contracts/cli.md)', () => {
  let pool: FakePool;
  let storage: PostgresStorage;
  let capture: Capture;

  beforeEach(() => {
    capture = captureOutput();
    pool = new FakePool();
    storage = new PostgresStorage(loadConfig(testEnv()), { createPool: () => pool });
  });

  afterEach(async () => {
    await storage.stop();
    const output = capture.text();
    capture.restore();
    expect(output).toBe('');
  });

  const onlyReads = () => {
    expect(pool.sent.length).toBeGreaterThan(0);
    for (const sql of pool.sent) expect(sql).toMatch(/^SELECT /);
  };

  it('na versão do código, libera o uso', async () => {
    expect(await storage.openPrepared()).toBe(true);
    expect(storage.isPrepared()).toBe(true);
    onlyReads();
    await expect(storage.accounts.hasAdministrator()).resolves.toBe(false);
  });

  for (const [title, respond] of [
    ['sem etapas', () => rows()],
    ['com etapas pendentes', () => rows({ version: 1 })],
    ['mais novo que o código', () => rows({ version: 1 }, { version: 2 }, { version: 3 }, { version: 4 })],
    ['sem a relação de versões', () => Promise.reject(new Error('SENTINELA-relacao-ausente'))],
  ] as const) {
    it(`${title}: recusa, sem alterar nada nem repetir`, async () => {
      pool.respond = respond;
      expect(await storage.openPrepared()).toBe(false);
      onlyReads();
      expect(pool.sent).toHaveLength(1);
      await expect(storage.accounts.hasAdministrator()).rejects.toBeInstanceOf(
        StorageUnavailableError,
      );
    });
  }

  it('inalcançável: recusa; depois de encerrado, nem consulta', async () => {
    pool.connecting = () => Promise.reject(new Error('SENTINELA-sem-rede'));
    expect(await storage.openPrepared()).toBe(false);
    await storage.stop();
    expect(await storage.openPrepared()).toBe(false);
    expect(pool.attempts).toBe(1);
  });
});
