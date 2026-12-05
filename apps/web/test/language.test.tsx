import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/app/App';
import { ADMIN, failure, fakeBackend, json, PASSWORD, QR } from './fake-backend';
import { renderIn } from './render';

const EN = ['Access name', 'Password', 'Sign in'];
const ES = ['Nombre de acceso', 'Contraseña', 'Entrar'];
const AT = '2026-01-01T12:00:00.000Z';
const dateIn = (locale: string) =>
  new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'medium' }).format(new Date(AT));

describe('idiomas', () => {
  let backend: ReturnType<typeof fakeBackend>;
  let health: unknown;

  beforeEach(() => {
    vi.useFakeTimers();
    backend = fakeBackend();
    health = { backend: 'available', whatsappIntegration: 'unauthenticated' };
    vi.stubGlobal('fetch', async (url: string, options?: RequestInit) =>
      url === '/api/health' ? json(health) : backend.fetch(url, options),
    );
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    localStorage.clear();
  });

  const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

  async function show(locale: 'en' | 'es' = 'en') {
    renderIn(locale, <App />);
    await advance(0);
  }

  async function click(name: string) {
    fireEvent.click(screen.getByRole('button', { name }));
    await advance(0);
  }

  const type = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });

  async function signIn(password = PASSWORD, [name, secret, button] = EN) {
    type(name as string, ADMIN);
    type(secret as string, password);
    await click(button as string);
  }

  const alertText = () => screen.queryByRole('alert')?.textContent ?? null;
  const sessionText = () => screen.getByTestId('session-state').textContent;
  const text = (testId: string) => screen.getByTestId(testId).textContent;
  const accessCalls = () =>
    backend.count('GET /api/session') + backend.count('POST /api/session');

  function selector(name: 'Language' | 'Idioma') {
    return within(screen.getByRole('group', { name }));
  }

  it('o seletor está sempre visível, cada idioma no próprio idioma, com o ativo marcado', async () => {
    await show();
    const group = selector('Language');
    for (const [name, lang, pressed] of [
      ['English', 'en', 'true'],
      ['Español', 'es', 'false'],
    ] as const) {
      const button = group.getByRole('button', { name });
      expect(button.getAttribute('lang')).toBe(lang);
      expect(button.getAttribute('aria-pressed')).toBe(pressed);
      expect(button.getAttribute('type')).toBe('button');
    }
    await signIn();
    await click('Español');
    expect(selector('Idioma').getByRole('button', { name: 'Español' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
  });

  it('um clique antes do acesso troca tudo, preservando o digitado e o alerta, sem chamar o login', async () => {
    await show();
    await signIn('SENTINELA-errado');
    expect(alertText()).toBe('Access denied.');
    type('Password', 'digitado');
    const calls = accessCalls();

    await click('Español');

    expect(alertText()).toBe('Acceso denegado.');
    expect((screen.getByLabelText('Contraseña') as HTMLInputElement).value).toBe('digitado');
    expect(screen.getByRole('button', { name: 'Entrar' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: 'Estado' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Estado de las conexiones' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Cuenta' })).toBeTruthy();
    expect(text('integration-status')).toBe('Integración de WhatsApp: no autenticada');
    expect(text('backend-status')).toBe('Backend: disponible');
    expect(document.documentElement.lang).toBe('es');
    expect(document.title).toBe('WhatsApp Agent - Panel de control');
    expect(accessCalls()).toBe(calls);
    expect(localStorage.getItem('whatsapp-agent.locale')).toBe('es');
  });

  it('um clique durante o pareamento preserva o acesso e o QR e traduz o que já está na tela', async () => {
    await show();
    await signIn();
    await click('Pair');
    backend.failures.set('GET /api/whatsapp/notices', failure(503, 'STORAGE_UNAVAILABLE'));
    await advance(5000);
    expect(alertText()).toBe('Storage unavailable.');
    const qr = screen.getByRole('img', { name: 'Pairing QR code' });
    const source = qr.getAttribute('src');
    expect(source).toBe(QR(backend.qrCount));
    const calls = backend.calls.length;
    const access = accessCalls();

    await click('Español');

    expect(backend.calls.length).toBe(calls);
    expect(accessCalls()).toBe(access);
    expect(screen.getByRole('img', { name: 'Código QR de emparejamiento' }).getAttribute('src')).toBe(
      source,
    );
    expect(alertText()).toBe('Almacenamiento no disponible.');
    expect(sessionText()).toBe('Sesión: conectando');
    for (const name of ['Emparejar', 'Desconectar', 'Salir', 'Cambiar contraseña']) {
      expect(screen.getByRole('button', { name })).toBeTruthy();
    }
    expect(screen.getByRole('heading', { name: 'Notificaciones recibidas' })).toBeTruthy();
    expect(screen.getByText('No se ha recibido ninguna notificación.')).toBeTruthy();

    await click('English');
    expect(alertText()).toBe('Storage unavailable.');
    expect(sessionText()).toBe('Session: connecting');
  });

  it('a orientação sem QR também troca de idioma', async () => {
    backend.qrAvailable = false;
    await show();
    await signIn();
    await click('Pair');
    await click('Español');
    expect(screen.getByRole('status').textContent).toContain('El código QR aún no está disponible');
  });

  it('avisos: tipos, cabeçalhos, datas e quantidades seguem o idioma ativo', async () => {
    const entry = (count: number) => ({ count, lastReceivedAt: AT });
    backend.notices = {
      total: 1234574,
      lastReceivedAt: AT,
      types: {
        'messages.upsert': entry(1234567),
        'connection.update': entry(2),
        other: entry(4),
        'SENTINELA.novo': entry(1),
        constructor: entry(1),
      },
    };
    await show();
    await signIn();
    const cells = () => screen.getAllByRole('cell').map((cell) => cell.textContent);
    const headers = () => screen.getAllByRole('columnheader').map((cell) => cell.textContent);
    const rows = (locale: string, count: string, names: string[]) =>
      [count, '2', '4', '1', '1'].flatMap((value, index) => [names[index], dateIn(locale), value]);

    expect(headers()).toEqual(['Type', 'Last received', 'Count']);
    expect(cells()).toEqual(
      rows('en', '1,234,567', ['New messages', 'Connection changes', 'Other', 'unknown', 'unknown']),
    );
    await click('Español');
    expect(headers()).toEqual(['Tipo', 'Última recepción', 'Cantidad']);
    expect(cells()).toEqual(
      rows('es', '1.234.567', [
        'Mensajes nuevos',
        'Cambios de conexión',
        'Otros',
        'desconocido',
        'desconocido',
      ]),
    );
    expect(dateIn('es')).not.toBe(dateIn('en'));
  });

  for (const state of ['SENTINELA', 'constructor', undefined]) {
    it(`estado de sessão não reconhecido (${state}) aparece como desconhecido`, async () => {
      await show();
      backend.state = state as string;
      await signIn();
      expect(sessionText()).toBe('Session: unknown');
      await click('Español');
      expect(sessionText()).toBe('Sesión: desconocido');
    });
  }

  const UNREADABLE = () => new Response('<html>SENTINELA', { status: 503 });
  for (const [name, answer, en, es] of [
    [
      '409 SESSION_ALREADY_CONNECTED',
      () => failure(409, 'SESSION_ALREADY_CONNECTED'),
      'A number is already connected.',
      'Ya hay un número conectado.',
    ],
    [
      '503 INTEGRATION_UNAVAILABLE',
      () => failure(503, 'INTEGRATION_UNAVAILABLE'),
      'WhatsApp integration unavailable.',
      'Integración de WhatsApp no disponible.',
    ],
    [
      '503 STORAGE_UNAVAILABLE',
      () => failure(503, 'STORAGE_UNAVAILABLE'),
      'Storage unavailable.',
      'Almacenamiento no disponible.',
    ],
    [
      'código desconhecido',
      () => failure(503, 'SENTINELA_CODE'),
      'The operation could not be completed.',
      'No se pudo completar la operación.',
    ],
    [
      'corpo ilegível',
      UNREADABLE,
      'The operation could not be completed.',
      'No se pudo completar la operación.',
    ],
    [
      '409 sem código',
      () => json({}, 409),
      'The operation could not be completed.',
      'No se pudo completar la operación.',
    ],
    [
      'código herdado de Object',
      () => failure(500, 'constructor'),
      'The operation could not be completed.',
      'No se pudo completar la operación.',
    ],
  ] as const) {
    it(`falha apresentada no idioma ativo: ${name}`, async () => {
      await show();
      await signIn();
      backend.pairingFailure = answer();
      await click('Pair');
      expect(alertText()).toBe(en);
      await click('Español');
      expect(alertText()).toBe(es);
      expect(document.body.textContent).not.toContain('SENTINELA');
    });
  }

  for (const [name, answer, message] of [
    ['credencial recusada', () => failure(401, 'INVALID_CREDENTIALS'), 'Acceso denegado.'],
    ['401 com outro código', () => failure(401, 'SENTINELA'), 'No se pudo entrar.'],
    ['falha não prevista', () => failure(500, 'INTERNAL_ERROR'), 'No se pudo entrar.'],
  ] as const) {
    it(`entrada recusada em espanhol: ${name}`, async () => {
      vi.stubGlobal('fetch', async (url: string, options: RequestInit = {}) =>
        url === '/api/health'
          ? json(health)
          : options.method === 'POST'
            ? answer()
            : failure(401, 'UNAUTHORIZED'),
      );
      await show('es');
      await signIn(PASSWORD, ES);
      expect(alertText()).toBe(message);
    });
  }

  it('navegador em espanhol abre tudo em espanhol', async () => {
    health = { backend: 'indisponivel' };
    await show('es');
    expect(text('backend-status')).toBe('Backend: no disponible');
    expect(text('integration-status')).toBe('Integración de WhatsApp: desconocido');
    expect(screen.getByLabelText('Nombre de acceso')).toBeTruthy();
  });
});
