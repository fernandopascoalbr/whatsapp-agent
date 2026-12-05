import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/app/App';
import { StatusPanel } from '../src/features/status';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const health = (whatsappIntegration: string) => json({ backend: 'available', whatsappIntegration });

const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe('estado das ligações', () => {
  const fetchMock = vi.fn<(url: string, options?: RequestInit) => Promise<Response>>();

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    cleanup();
    fetchMock.mockReset();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  async function show() {
    render(<StatusPanel />);
    await advance(0);
  }

  const text = (testId: string) => screen.getByTestId(testId).textContent;

  function expectStates(backend: string, integration: string) {
    expect(text('backend-status')).toBe(`Backend: ${backend}`);
    expect(text('integration-status')).toBe(`Integração de WhatsApp: ${integration}`);
  }

  for (const [value, label] of [
    ['available', 'disponível'],
    ['unavailable', 'indisponível'],
    ['unauthenticated', 'não autenticada'],
  ] as const) {
    it(`backend disponível e integração ${label}`, async () => {
      fetchMock.mockResolvedValue(health(value));
      await show();
      expectStates('disponível', label);
    });
  }

  const failures: [string, () => Promise<Response>][] = [
    ['fetch falho', () => Promise.reject(new TypeError('rede'))],
    ['status diferente de 200', () => Promise.resolve(json({}, 502))],
    ['corpo que não é JSON', () => Promise.resolve(new Response('<html>'))],
    ['corpo sem os campos', () => Promise.resolve(json({ backend: 'available' }))],
    ['estado desconhecido', () => Promise.resolve(health('talvez'))],
    ['corpo nulo', () => Promise.resolve(json(null))],
  ];
  for (const [name, answer] of failures) {
    it(`${name} → backend indisponível e integração desconhecida`, async () => {
      fetchMock.mockImplementation(answer);
      await show();
      expectStates('indisponível', 'desconhecida');
    });
  }

  it('sem resposta em 5 s → backend indisponível, sem carregamento sem fim', async () => {
    fetchMock.mockImplementation(
      (_url, options) =>
        new Promise((_resolve, reject) => {
          options?.signal?.addEventListener('abort', () => reject(new Error('abortado')));
        }),
    );
    await show();
    await advance(4900);
    expectStates('verificando', 'verificando');
    await advance(200);
    expectStates('indisponível', 'desconhecida');
  });

  it('atualiza a cada 10 s e acompanha a queda e o retorno', async () => {
    fetchMock.mockResolvedValueOnce(health('available'));
    fetchMock.mockRejectedValueOnce(new TypeError('rede'));
    fetchMock.mockResolvedValueOnce(health('available'));
    await show();
    expectStates('disponível', 'disponível');
    await advance(9900);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await advance(100);
    expectStates('indisponível', 'desconhecida');
    await advance(10_000);
    expectStates('disponível', 'disponível');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('para de consultar quando a página é fechada', async () => {
    fetchMock.mockResolvedValue(health('available'));
    await show();
    cleanup();
    await advance(30_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('a página inicial mostra o estado e só chama caminhos relativos /api/', async () => {
    fetchMock.mockImplementation(async (url) =>
      url === '/api/health' ? health('available') : json({ error: { code: 'UNAUTHORIZED' } }, 401),
    );
    render(<App />);
    await advance(20_000);
    expectStates('disponível', 'disponível');
    expect(fetchMock.mock.calls.length).toBeGreaterThan(0);
    for (const [url] of fetchMock.mock.calls) expect(url).toMatch(/^\/api\//);
  });
});
