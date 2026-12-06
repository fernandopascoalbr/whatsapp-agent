// Sem banco: leitura do registro antigo (data-model) e repetição da preparação.
import { chmod, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LegacyReadError, readLegacyNotices } from '../src/storage/migrations/legacy-notices.js';
import { PostgresStorage } from '../src/storage/postgres-storage.js';
import { loadConfig } from '../src/shared/config.js';
import { captureOutput, type Capture } from './capture-output.js';
import { FakePool, rows, upToDate } from './fake-pg.js';
import { testEnv } from './test-env.js';

const AT = '2026-01-01T12:00:00.000Z';
const EARLIER = '2026-01-01T11:59:00.000Z';
const VALID = {
  total: 3,
  lastReceivedAt: AT,
  types: {
    'messages.upsert': { count: 2, lastReceivedAt: AT },
    'connection.update': { count: 1, lastReceivedAt: EARLIER },
  },
};

describe('registro antigo de avisos', () => {
  let folder: string;
  let capture: Capture;
  const file = () => join(folder, 'notices.json');

  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'legacy-'));
    capture = captureOutput();
  });

  afterEach(async () => {
    const output = capture.text();
    capture.restore();
    await rm(folder, { recursive: true, force: true });
    expect(output).not.toContain('SENTINELA');
  });

  it('inexistente → nenhum registro', async () => {
    expect(await readLegacyNotices(folder)).toEqual([]);
    expect(await readLegacyNotices(join(folder, 'nao', 'existe'))).toEqual([]);
  });

  it('válido → um registro por tipo presente, sem tocar no arquivo', async () => {
    const content = JSON.stringify(VALID);
    await writeFile(file(), content);
    const before = (await stat(file())).mtimeMs;
    expect(await readLegacyNotices(folder)).toEqual([
      { type: 'messages.upsert', count: 2, lastReceivedAt: AT },
      { type: 'connection.update', count: 1, lastReceivedAt: EARLIER },
    ]);
    expect(await readFile(file(), 'utf8')).toBe(content);
    expect((await stat(file())).mtimeMs).toBe(before);
  });

  for (const [name, content] of [
    ['JSON inválido', '{"total": SENTINELA'],
    ['nulo', 'null'],
    ['formato errado', '{"total":"SENTINELA"}'],
    ['tipo fora do conjunto', '{"total":1,"lastReceivedAt":null,"types":{"SENTINELA":{}}}'],
    [
      'horário que não é instante',
      '{"total":1,"lastReceivedAt":"SENTINELA","types":{"other":{"count":1,"lastReceivedAt":"SENTINELA"}}}',
    ],
    [
      'instante impossível',
      '{"total":1,"lastReceivedAt":null,"types":{"other":{"count":1,"lastReceivedAt":"2026-13-45T99:00:00.000Z"}}}',
    ],
    ['contagem negativa', `{"total":0,"lastReceivedAt":null,"types":{"other":{"count":-1,"lastReceivedAt":"${AT}"}}}`],
    ['sem types', '{"total":0,"lastReceivedAt":null}'],
  ] as const) {
    it(`inválido (${name}) → nenhum registro, arquivo preservado e nada no log`, async () => {
      await writeFile(file(), content);
      expect(await readLegacyNotices(folder)).toEqual([]);
      expect(await readFile(file(), 'utf8')).toBe(content);
    });
  }

  it('sem permissão de leitura (EACCES) lança: não é tratado como inválido', async () => {
    await writeFile(file(), JSON.stringify(VALID));
    await chmod(file(), 0o000);
    await expect(readLegacyNotices(folder)).rejects.toBeInstanceOf(LegacyReadError);
  });

  it('falha de leitura (EISDIR, como EIO) lança, sem citar caminho ou conteúdo', async () => {
    await mkdir(file());
    const error = await readLegacyNotices(folder).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(LegacyReadError);
    expect((error as Error).message).not.toContain(folder);
  });
});

describe('preparação do armazenamento (pg e relógio falsos)', () => {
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
    const output = capture.text();
    capture.restore();
    vi.useRealTimers();
    expect(output).not.toContain('SENTINELA');
  });

  const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms);
  const lines = () => capture.text().split('\n').filter(Boolean);
  const refuse = (code?: string) => () =>
    Promise.reject(Object.assign(new Error('SENTINELA erro do pg'), code && { code }));

  const UNREACHABLE = 'backend: storage pending (unreachable)';
  const CREDENTIALS = 'backend: storage pending (credentials refused)';
  const NEWER = 'backend: storage pending (newer version)';
  const PREPARED = 'backend: storage prepared';

  it('repete a cada 2 s e registra a causa só quando ela muda', async () => {
    pool.connecting = refuse('ECONNREFUSED');
    storage.start();
    await advance(0);
    expect(pool.attempts).toBe(1);
    await advance(1999);
    expect(pool.attempts).toBe(1);
    await advance(1);
    expect(pool.attempts).toBe(2);
    await advance(6000);
    expect(pool.attempts).toBe(5);
    expect(lines()).toEqual([UNREACHABLE]);

    pool.connecting = refuse('28P01');
    await advance(6000);
    expect(lines()).toEqual([UNREACHABLE, CREDENTIALS]);

    pool.connecting = undefined;
    await advance(2000);
    expect(storage.isPrepared()).toBe(true);
    expect(lines()).toEqual([UNREACHABLE, CREDENTIALS, PREPARED]);
    const attempts = pool.attempts;
    await advance(60_000);
    expect(pool.attempts).toBe(attempts);
  });

  it('cada tentativa é limitada a 10 s', async () => {
    pool.respond = () => new Promise(() => {});
    storage.start();
    await advance(9999);
    expect(pool.attempts).toBe(1);
    await advance(1);
    expect(lines()).toEqual([UNREACHABLE]);
    expect(pool.clients[0]?.released).toEqual([true]);
    await advance(2000);
    expect(pool.attempts).toBe(2);
  });

  it('versão mais nova: causa própria, repetida, sem alterar nada', async () => {
    pool.respond = (sql) =>
      /FROM schema_migration/.test(sql)
        ? rows({ version: 1 }, { version: 2 }, { version: 3 }, { version: 4 }, { version: 99 })
        : rows();
    storage.start();
    await advance(6000);
    expect(pool.attempts).toBe(4);
    expect(lines()).toEqual([NEWER]);
    expect(pool.sent.filter((sql) => /^(INSERT|ALTER|DROP)/.test(sql))).toEqual([]);
    expect(storage.isPrepared()).toBe(false);
  });

  it('sequência que não é prefixo da conhecida também é versão mais nova', async () => {
    pool.respond = (sql) => (/FROM schema_migration/.test(sql) ? rows({ version: 2 }) : rows());
    storage.start();
    await advance(0);
    expect(lines()).toEqual([NEWER]);
  });

  it('etapa com falha é identificada pelo número constante do código e desfeita', async () => {
    pool.respond = (sql) => {
      if (/FROM schema_migration/.test(sql)) return rows();
      if (/CREATE TABLE notice /.test(sql)) return refuse('42601')();
      return rows();
    };
    storage.start();
    await advance(0);
    expect(lines()).toEqual(['backend: storage pending (step 1 failed)']);
    expect(pool.sent.at(-1)).toBe('ROLLBACK');
  });

  it('registro antigo ilegível tem causa própria e a etapa fica pendente', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'legacy-'));
    await mkdir(join(folder, 'notices.json'));
    await storage.stop();
    storage = new PostgresStorage(loadConfig(testEnv({ DATA_DIR: folder })), {
      createPool: () => pool,
    });
    pool.respond = (sql) =>
      /FROM schema_migration/.test(sql) ? rows({ version: 1 }) : upToDate(sql);
    vi.useRealTimers();
    storage.start();
    await vi.waitFor(() =>
      expect(lines()).toEqual(['backend: storage pending (legacy notices unreadable)']),
    );
    expect(pool.sent.at(-1)).toBe('ROLLBACK');
    expect(pool.sent.filter((sql) => sql.startsWith('INSERT INTO schema_migration'))).toEqual([]);
    await rm(folder, { recursive: true, force: true });
  });

  it('stop encerra a repetição e o pool', async () => {
    pool.connecting = refuse('ECONNREFUSED');
    storage.start();
    await advance(0);
    await storage.stop();
    await advance(60_000);
    expect(pool.attempts).toBe(1);
    expect(pool.ended).toBe(true);
  });
});
