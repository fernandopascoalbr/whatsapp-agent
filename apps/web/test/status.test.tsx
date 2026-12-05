import { act, cleanup, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/app/App';
import { StatusPanel } from '../src/features/status';
import { renderIn } from './render';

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
    renderIn('en', <StatusPanel />);
    await advance(0);
  }

  const text = (testId: string) => screen.getByTestId(testId).textContent;

  function expectStates(backend: string, integration: string) {
    expect(text('backend-status')).toBe(`Backend: ${backend}`);
    expect(text('integration-status')).toBe(`WhatsApp integration: ${integration}`);
  }

  for (const [value, label] of [
    ['available', 'available'],
    ['unavailable', 'unavailable'],
    ['unauthenticated', 'not authenticated'],
  ] as const) {
    it(`backend disponível e integração ${label}`, async () => {
      fetchMock.mockResolvedValue(health(value));
      await show();
      expectStates('available', label);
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
      expectStates('unavailable', 'unknown');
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
    expectStates('checking', 'checking');
    await advance(200);
    expectStates('unavailable', 'unknown');
  });

  it('atualiza a cada 10 s e acompanha a queda e o retorno', async () => {
    fetchMock.mockResolvedValueOnce(health('available'));
    fetchMock.mockRejectedValueOnce(new TypeError('rede'));
    fetchMock.mockResolvedValueOnce(health('available'));
    await show();
    expectStates('available', 'available');
    await advance(9900);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await advance(100);
    expectStates('unavailable', 'unknown');
    await advance(10_000);
    expectStates('available', 'available');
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
    renderIn('en', <App />);
    await advance(20_000);
    expectStates('available', 'available');
    expect(fetchMock.mock.calls.length).toBeGreaterThan(0);
    for (const [url] of fetchMock.mock.calls) expect(url).toMatch(/^\/api\//);
  });

  describe('administrador', () => {
    for (const [name, value, expected] of [
      ['presente', 'present', 'present'],
      ['ausente', 'missing', 'missing'],
      ['desconhecido', 'unknown', 'unknown'],
      ['não informado', undefined, 'unknown'],
      ['não reconhecido', 'SENTINELA', 'unknown'],
    ] as const) {
      it(`${name} é repassado à moldura como ${expected}`, async () => {
        fetchMock.mockResolvedValue(
          json({ backend: 'available', whatsappIntegration: 'available', administrator: value }),
        );
        const received = vi.fn();
        renderIn('en', <StatusPanel onAdministrator={received} />);
        await advance(0);
        expect(received).toHaveBeenLastCalledWith(expected);
      });
    }

    it('backend sem resposta → desconhecido', async () => {
      fetchMock.mockRejectedValue(new TypeError('rede'));
      const received = vi.fn();
      renderIn('en', <StatusPanel onAdministrator={received} />);
      await advance(0);
      expect(received).toHaveBeenLastCalledWith('unknown');
    });

    for (const [locale, start] of [
      ['en', 'No administrator yet.'],
      ['es', 'Aún no hay administrador.'],
    ] as const) {
      it(`ausente: a página avisa com o comando, em ${locale} (US1.1)`, async () => {
        fetchMock.mockImplementation(async (url) =>
          url === '/api/health'
            ? json({ backend: 'available', whatsappIntegration: 'available', administrator: 'missing' })
            : json({ error: { code: 'UNAUTHORIZED' } }, 401),
        );
        renderIn(locale, <App />);
        await advance(0);
        const notice = screen.getByRole('status').textContent;
        expect(notice).toContain(start);
        expect(notice).toContain('pnpm admin:create');
      });
    }
  });

  describe('linha do administrador', () => {
    const line = () => screen.queryByTestId('administrator-status')?.textContent ?? null;
    const withAdministrator = (administrator?: unknown) =>
      json({ backend: 'available', whatsappIntegration: 'available', administrator });

    for (const [locale, label] of [
      ['en', 'Administrator: unknown'],
      ['es', 'Administrador: desconocido'],
    ] as const) {
      for (const [name, answer] of [
        ['desconhecido', () => Promise.resolve(withAdministrator('unknown'))],
        ['não informado', () => Promise.resolve(withAdministrator())],
        ['não reconhecido', () => Promise.resolve(withAdministrator('SENTINELA'))],
        ['backend sem resposta', () => Promise.reject(new TypeError('rede'))],
      ] as const) {
        it(`${name} (${locale}) → desconhecido`, async () => {
          fetchMock.mockImplementation(answer);
          renderIn(locale, <StatusPanel />);
          await advance(0);
          expect(line()).toBe(label);
        });
      }
    }

    for (const value of ['present', 'missing']) {
      it(`${value}: nenhuma linha nova`, async () => {
        fetchMock.mockResolvedValue(withAdministrator(value));
        await show();
        expect(line()).toBeNull();
      });
    }

    it('antes da primeira resposta não há linha; ela sai quando o valor volta a ser conhecido', async () => {
      fetchMock.mockReturnValueOnce(new Promise(() => {}));
      await show();
      expect(line()).toBeNull();
      cleanup();
      fetchMock.mockResolvedValueOnce(withAdministrator('unknown'));
      fetchMock.mockResolvedValueOnce(withAdministrator('present'));
      await show();
      expect(line()).toBe('Administrator: unknown');
      await advance(10_000);
      expect(line()).toBeNull();
    });
  });

  describe('armazenamento', () => {
    const withStorage = (storage?: unknown) =>
      json({ backend: 'available', whatsappIntegration: 'available', storage });
    const storage = () => text('storage-status');

    for (const [locale, name, value, label] of [
      ['en', 'disponível', 'available', 'Storage: available'],
      ['en', 'indisponível', 'unavailable', 'Storage: unavailable'],
      ['es', 'disponível', 'available', 'Almacenamiento: disponible'],
      ['es', 'indisponível', 'unavailable', 'Almacenamiento: no disponible'],
    ] as const) {
      it(`${name} (${locale})`, async () => {
        fetchMock.mockResolvedValue(withStorage(value));
        renderIn(locale, <StatusPanel />);
        await advance(0);
        expect(storage()).toBe(label);
      });
    }

    for (const [locale, label] of [
      ['en', 'Storage: unknown'],
      ['es', 'Almacenamiento: desconocido'],
    ] as const) {
      for (const [name, value] of [
        ['ausente', undefined],
        ['não reconhecido', 'SENTINELA'],
        ['de outro tipo', 1],
      ] as const) {
        it(`${name} (${locale}) → desconhecido, sem afetar backend e integração`, async () => {
          fetchMock.mockResolvedValue(withStorage(value));
          renderIn(locale, <StatusPanel />);
          await advance(0);
          expect(storage()).toBe(label);
          expect(text('backend-status')).toBe(
            locale === 'en' ? 'Backend: available' : 'Backend: disponible',
          );
          expect(text('integration-status')).toMatch(/(available|disponible)$/);
          expect(document.body.textContent).not.toContain('SENTINELA');
        });
      }

      it(`backend sem resposta (${locale}) → desconhecido`, async () => {
        fetchMock.mockRejectedValue(new TypeError('rede'));
        renderIn(locale, <StatusPanel />);
        await advance(0);
        expect(storage()).toBe(label);
      });
    }

    it('antes da primeira resposta aparece como verificando', async () => {
      fetchMock.mockReturnValue(new Promise(() => {}));
      await show();
      expect(storage()).toBe('Storage: checking');
    });

    it('a queda e o retorno aparecem em até uma consulta de 10 s', async () => {
      fetchMock.mockResolvedValueOnce(withStorage('available'));
      fetchMock.mockResolvedValueOnce(withStorage('unavailable'));
      fetchMock.mockResolvedValueOnce(withStorage('available'));
      await show();
      expect(storage()).toBe('Storage: available');
      await advance(10_000);
      expect(storage()).toBe('Storage: unavailable');
      await advance(10_000);
      expect(storage()).toBe('Storage: available');
    });
  });
});
