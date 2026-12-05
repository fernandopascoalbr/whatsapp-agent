import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OperatorPanel } from '../src/OperatorPanel';

const SECRET = 'SENTINELA-segredo-operador';
const QR = (n: number) => `data:image/png;base64,SENTINELAQR${n}`;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const noContent = () => new Response(null, { status: 204 });
const failure = (status: number, code: string) => json({ error: { code } }, status);

/** Backend falso com o contrato de contracts/http-api.md. */
function fakeBackend() {
  const backend = {
    authenticated: false,
    state: 'disconnected',
    qrCount: 0,
    qrAvailable: true,
    pairingFailure: undefined as Response | undefined,
    notices: { total: 0, lastReceivedAt: null as string | null, types: {} as object },
    calls: [] as { url: string; method: string; headers: Headers; body: string }[],
    count: (route: string) =>
      backend.calls.filter((call) => `${call.method} ${call.url}` === route).length,
    fetch: async (url: string, options: RequestInit = {}) => {
      const method = options.method ?? 'GET';
      const body = String(options.body ?? '');
      backend.calls.push({ url, method, headers: new Headers(options.headers), body });
      const route = `${method} ${url}`;
      if (route === 'POST /api/operator/session') {
        if ((JSON.parse(body) as { secret: string }).secret !== SECRET) {
          return failure(401, 'INVALID_CREDENTIALS');
        }
        backend.authenticated = true;
        return noContent();
      }
      if (!backend.authenticated) return failure(401, 'UNAUTHORIZED');
      switch (route) {
        case 'GET /api/operator/session':
          return noContent();
        case 'DELETE /api/operator/session':
          backend.authenticated = false;
          return noContent();
        case 'GET /api/whatsapp/session':
          return json({ state: backend.state });
        case 'POST /api/whatsapp/session/pairing': {
          if (backend.pairingFailure) return backend.pairingFailure.clone();
          backend.state = 'connecting';
          backend.qrCount += 1;
          return json({ state: 'connecting', qrCode: backend.qrAvailable ? QR(backend.qrCount) : null });
        }
        case 'DELETE /api/whatsapp/session':
          backend.state = 'disconnected';
          return noContent();
        case 'GET /api/whatsapp/notices':
          return json(backend.notices);
        default:
          return failure(404, 'NOT_FOUND');
      }
    },
  };
  return backend;
}

describe('painel do operador', () => {
  let backend: ReturnType<typeof fakeBackend>;
  const written: unknown[] = [];

  beforeEach(() => {
    vi.useFakeTimers();
    backend = fakeBackend();
    vi.stubGlobal('fetch', backend.fetch);
    written.length = 0;
    for (const name of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, name).mockImplementation((...values) => void written.push(...values));
    }
    for (const storage of [localStorage, sessionStorage]) {
      vi.spyOn(storage, 'setItem').mockImplementation((...values) => void written.push(...values));
    }
  });

  afterEach(() => {
    cleanup();
    const output = written.map(String).join(' ') + location.href + document.cookie;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    expect(output).not.toContain('SENTINELA');
    for (const call of backend.calls) {
      expect(call.url).toMatch(/^\/api\/[a-z/]+$/);
      if (call.method !== 'GET') expect(call.headers.get('x-requested-with')).toBe('whatsapp-agent');
      if (call.body) expect(call.headers.get('content-type')).toBe('application/json');
      if (call.url !== '/api/operator/session') expect(call.body).not.toContain(SECRET);
    }
  });

  const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

  async function show() {
    render(<OperatorPanel />);
    await advance(0);
  }

  async function click(name: string) {
    fireEvent.click(screen.getByRole('button', { name }));
    await advance(0);
  }

  const secretField = () => screen.getByLabelText('Segredo de operador') as HTMLInputElement;

  async function signIn(secret = SECRET) {
    fireEvent.change(secretField(), { target: { value: secret } });
    await click('Entrar');
  }

  async function authenticated(state = 'disconnected') {
    backend.state = state;
    await show();
    await signIn();
  }

  const sessionText = () => screen.getByTestId('session-state').textContent;
  const qrImage = () => screen.queryByRole('img', { name: 'QR code de pareamento' });

  it('pede o segredo em campo de senha e não mostra nada da sessão', async () => {
    await show();
    expect(secretField().type).toBe('password');
    expect(screen.queryByTestId('session-state')).toBeNull();
    await advance(20_000);
    expect(backend.calls.map((call) => `${call.method} ${call.url}`)).toEqual([
      'GET /api/operator/session',
    ]);
  });

  it('segredo incorreto: nega sem detalhes e sem estado da sessão', async () => {
    await show();
    await signIn('SENTINELA-errado');
    expect(screen.getByRole('alert').textContent).toBe('Acesso negado.');
    expect(secretField().value).toBe('');
    expect(screen.queryByTestId('session-state')).toBeNull();
  });

  it('backend fora: não entra e não expõe detalhes', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('SENTINELA')));
    await show();
    await signIn();
    expect(screen.getByRole('alert').textContent).toBe('Não foi possível entrar.');
  });

  it('com acesso ainda válido, entra direto', async () => {
    backend.authenticated = true;
    await show();
    expect(sessionText()).toBe('Sessão: não conectado');
  });

  for (const [state, label] of [
    ['connected', 'conectado'],
    ['connecting', 'conectando'],
    ['disconnected', 'não conectado'],
    ['integration_unavailable', 'integração indisponível'],
  ] as const) {
    it(`mostra o estado ${state}`, async () => {
      await authenticated(state);
      expect(sessionText()).toBe(`Sessão: ${label}`);
    });
  }

  it('atualiza o estado a cada 3 s', async () => {
    await authenticated();
    backend.state = 'connected';
    await advance(2900);
    expect(sessionText()).toBe('Sessão: não conectado');
    await advance(100);
    expect(sessionText()).toBe('Sessão: conectado');
  });

  it('parear mostra o QR, renovado a cada 5 s enquanto conectando', async () => {
    await authenticated();
    expect(qrImage()).toBeNull();
    await click('Parear');
    expect(qrImage()?.getAttribute('src')).toBe(QR(1));
    await advance(4900);
    expect(backend.count('POST /api/whatsapp/session/pairing')).toBe(1);
    await advance(100);
    expect(qrImage()?.getAttribute('src')).toBe(QR(2));
    await advance(5000);
    expect(qrImage()?.getAttribute('src')).toBe(QR(3));
  });

  it('ao conectar, o QR some e a renovação para', async () => {
    await authenticated();
    await click('Parear');
    backend.state = 'connected';
    await advance(3000);
    expect(qrImage()).toBeNull();
    await advance(20_000);
    expect(backend.count('POST /api/whatsapp/session/pairing')).toBe(1);
    expect((screen.getByRole('button', { name: 'Parear' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('QR esgotado: volta a não conectado e permite parear de novo', async () => {
    await authenticated();
    await click('Parear');
    backend.state = 'disconnected';
    await advance(3000);
    expect(qrImage()).toBeNull();
    await click('Parear');
    expect(qrImage()).not.toBeNull();
  });

  it('sem QR na resposta, orienta o operador', async () => {
    await authenticated();
    backend.qrAvailable = false;
    await click('Parear');
    expect(qrImage()).toBeNull();
    expect(screen.getByRole('status').textContent).toContain('QR code ainda não disponível');
  });

  for (const [status, code, message] of [
    [409, 'SESSION_ALREADY_CONNECTED', 'Já há um número conectado.'],
    [503, 'INTEGRATION_UNAVAILABLE', 'Integração de WhatsApp indisponível.'],
  ] as const) {
    it(`pareamento recusado (${status}) é informado`, async () => {
      await authenticated();
      backend.pairingFailure = failure(status, code);
      await click('Parear');
      expect(screen.getByRole('alert').textContent).toBe(message);
      expect(qrImage()).toBeNull();
    });
  }

  it('desconectar encerra a renovação do QR e não pareia de novo', async () => {
    await authenticated();
    await click('Parear');
    await click('Desconectar');
    expect(backend.count('DELETE /api/whatsapp/session')).toBe(1);
    expect(sessionText()).toBe('Sessão: não conectado');
    expect(qrImage()).toBeNull();
    await advance(20_000);
    expect(backend.count('POST /api/whatsapp/session/pairing')).toBe(1);
  });

  it('mostra tipo, horário e quantidade dos avisos, atualizados a cada 5 s', async () => {
    await authenticated();
    expect(screen.getByText('Nenhum aviso recebido.')).toBeTruthy();
    const at = '2026-01-01T12:00:00.000Z';
    backend.notices = {
      total: 3,
      lastReceivedAt: at,
      types: { 'messages.upsert': { count: 3, lastReceivedAt: at } },
    };
    await advance(5000);
    const cells = screen.getAllByRole('cell').map((cell) => cell.textContent);
    expect(cells).toEqual(['messages.upsert', new Date(at).toLocaleString('pt-BR'), '3']);
  });

  it('sair volta ao login e para as consultas', async () => {
    await authenticated();
    await click('Sair');
    expect(secretField().value).toBe('');
    const calls = backend.calls.length;
    await advance(20_000);
    expect(backend.calls.length).toBe(calls);
  });

  it('401 em qualquer consulta volta ao login', async () => {
    await authenticated('connected');
    backend.authenticated = false;
    await advance(3000);
    expect(secretField()).toBeTruthy();
    expect(screen.queryByTestId('session-state')).toBeNull();
  });

  it('401 ao parear volta ao login', async () => {
    await authenticated();
    backend.authenticated = false;
    await click('Parear');
    expect(secretField()).toBeTruthy();
  });
});
