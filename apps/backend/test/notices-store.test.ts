import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NoticesStore } from '../src/storage/notices-store.js';
import { captureOutput } from './capture-output.js';

const EMPTY = { total: 0, lastReceivedAt: null, types: {} };

describe('registro de avisos', () => {
  let folder: string;
  let store: NoticesStore;
  const file = () => join(folder, 'notices.json');
  const saved = async () => JSON.parse(await readFile(file(), 'utf8'));

  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'notices-'));
    store = new NoticesStore(folder);
  });

  afterEach(async () => {
    vi.useRealTimers();
    await rm(folder, { recursive: true, force: true });
  });

  it('sem arquivo, está zerado', async () => {
    expect(await store.read()).toEqual(EMPTY);
  });

  it('grava tipo, horário de recebimento e contagem no formato do data-model', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-01-01T11:59:00.000Z') });
    await store.record('connection.update');
    vi.setSystemTime(new Date('2026-01-01T12:00:00.000Z'));
    await store.record('messages.upsert');
    await store.record('messages.upsert');

    const expected = {
      total: 3,
      lastReceivedAt: '2026-01-01T12:00:00.000Z',
      types: {
        'messages.upsert': { count: 2, lastReceivedAt: '2026-01-01T12:00:00.000Z' },
        'connection.update': { count: 1, lastReceivedAt: '2026-01-01T11:59:00.000Z' },
      },
    };
    expect(await saved()).toEqual(expected);
    expect(await store.read()).toEqual(expected);
  });

  it('nenhum texto vindo do aviso é gravado: tipo fora do conjunto fechado vira other', async () => {
    await store.record('SENTINELA.evento');
    await store.record('__proto__');
    await store.record('constructor');
    const content = await readFile(file(), 'utf8');
    expect(content).not.toMatch(/SENTINELA|__proto__|constructor/);
    expect(Object.keys((await saved()).types)).toEqual(['other']);
    expect((await store.read()).types.other?.count).toBe(3);
  });

  it('preserva a contagem ao recriar o armazenamento', async () => {
    await store.record('messages.upsert');
    const again = new NoticesStore(folder);
    expect((await again.read()).total).toBe(1);
    await again.record('messages.upsert');
    expect((await again.read()).total).toBe(2);
  });

  it('100 registros concorrentes sem perda e sem arquivo temporário sobrando', async () => {
    const types = ['messages.upsert', 'connection.update', 'x.y', 'messages.upsert'];
    await Promise.all(Array.from({ length: 100 }, (_, i) => store.record(types[i % 4] as string)));
    const result = await store.read();
    expect(result.total).toBe(100);
    expect(result.types['messages.upsert']?.count).toBe(50);
    expect(result.types['connection.update']?.count).toBe(25);
    expect(result.types.other?.count).toBe(25);
    expect(await readdir(folder)).toEqual(['notices.json']);
  });

  const corrupted = [
    ['JSON inválido', '{"total": SENTINELA'],
    ['nulo', 'null'],
    ['formato errado', '{"total":"SENTINELA"}'],
    ['tipo fora do conjunto', '{"total":1,"lastReceivedAt":null,"types":{"SENTINELA":{}}}'],
    [
      'horário que não é instante',
      '{"total":1,"lastReceivedAt":"SENTINELA","types":{"other":{"count":1,"lastReceivedAt":"SENTINELA"}}}',
    ],
  ] as const;
  for (const [name, content] of corrupted) {
    it(`arquivo corrompido (${name}) → zerado, sem registrar o conteúdo`, async () => {
      await writeFile(file(), content);
      const capture = captureOutput();
      try {
        expect(await store.read()).toEqual(EMPTY);
        await store.record('messages.upsert');
        expect(capture.text()).not.toContain('SENTINELA');
      } finally {
        capture.restore();
      }
      expect((await saved()).total).toBe(1);
      expect(await readFile(file(), 'utf8')).not.toContain('SENTINELA');
    });
  }

  it('campos estranhos no arquivo não são devolvidos', async () => {
    await writeFile(file(), '{"total":0,"lastReceivedAt":null,"types":{},"extra":"SENTINELA"}');
    expect(await store.read()).toEqual(EMPTY);
  });

  it('uma falha de gravação não trava os registros seguintes', async () => {
    const missing = new NoticesStore(join(folder, 'ainda', 'nao'));
    await expect(missing.record('messages.upsert')).rejects.toThrow();
    await mkdir(join(folder, 'ainda', 'nao'), { recursive: true });
    await missing.record('messages.upsert');
    expect((await missing.read()).total).toBe(1);
  });
});
