// Descarte periódico de acessos expirados e de controles de tentativas sem efeito (FR-020).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { PurgeService } from '../src/features/accounts/index.js';
import { captureOutput, type Capture } from './capture-output.js';
import { FakeStorage } from './fake-storage.js';
import { testEnv } from './test-env.js';

const MINUTE = 60_000;
const NOW = new Date('2026-01-01T12:00:00.000Z');
const at = (ms: number) => new Date(NOW.getTime() + ms);

describe('descarte', () => {
  let storage: FakeStorage;
  let purge: PurgeService;
  let capture: Capture;

  beforeEach(() => {
    vi.useFakeTimers({ now: NOW });
    storage = new FakeStorage();
    purge = new PurgeService(storage);
    capture = captureOutput();
  });

  afterEach(() => {
    purge.stop();
    capture.restore();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  /** Um acesso e um controle de tentativas que vencem em `ms`. */
  function seed(label: string, ms: number) {
    storage.accounts.accesses.set(label, { accountId: 'id', expiresAt: at(ms) });
    storage.accounts.attempts.set(label, {
      failedAt: [],
      pendingAt: [],
      lockedUntil: null,
      expiresAt: at(ms),
    });
  }

  const kept = () => [
    [...storage.accounts.accesses.keys()],
    [...storage.accounts.attempts.keys()],
  ];

  const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms);

  it('apaga os vencidos ao iniciar e mantém os que ainda valem', async () => {
    seed('vencido', -1000);
    seed('vigente', 60 * MINUTE);
    purge.start();
    await advance(0);
    expect(kept()).toEqual([['vigente'], ['vigente']]);
  });

  it('repete a cada 60 s', async () => {
    purge.start();
    await advance(0);
    seed('curto', 1000);
    await advance(MINUTE - 1);
    expect(kept()).toEqual([['curto'], ['curto']]);
    await advance(1);
    expect(kept()).toEqual([[], []]);
    seed('outro', 0);
    await advance(MINUTE);
    expect(kept()).toEqual([[], []]);
    expect(storage.accounts.calls).toEqual(Array(3).fill('purgeExpired'));
  });

  it('ignora o armazenamento fora, sem registrar nada, e retoma quando volta', async () => {
    storage.available = false;
    seed('vencido', -1000);
    purge.start();
    await advance(2 * MINUTE);
    expect(kept()).toEqual([['vencido'], ['vencido']]);
    storage.available = true;
    await advance(MINUTE);
    expect(kept()).toEqual([[], []]);
    expect(capture.text()).toBe('');
  });

  it('uma falha inesperada não interrompe o descarte nem expõe a exceção', async () => {
    storage.failure = new Error('SENTINELA-detalhe');
    purge.start();
    await advance(0);
    storage.failure = undefined;
    seed('vencido', -1000);
    await advance(MINUTE);
    expect(kept()).toEqual([[], []]);
    expect(capture.text()).not.toBe('');
    expect(capture.text()).not.toContain('SENTINELA');
  });

  it('iniciar duas vezes não duplica a repetição', async () => {
    purge.start();
    purge.start();
    await advance(MINUTE);
    expect(storage.accounts.calls).toHaveLength(2);
  });

  it('para no encerramento', async () => {
    purge.start();
    await advance(0);
    purge.stop();
    storage.accounts.calls = [];
    await advance(10 * MINUTE);
    expect(storage.accounts.calls).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a aplicação oferece o serviço, e montá-la não inicia o descarte', async () => {
    const app = await createApp(testEnv(), storage);
    await app.init();
    try {
      await advance(2 * MINUTE);
      expect(storage.accounts.calls).toEqual([]);
      app.get(PurgeService).start();
      await advance(0);
      expect(storage.accounts.calls).toEqual(['purgeExpired']);
    } finally {
      app.get(PurgeService).stop();
      await app.close();
    }
  });
});
