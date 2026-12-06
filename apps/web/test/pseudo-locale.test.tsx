// Regra `pseudo` (contracts/ui.md): com um catálogo de marcadores, todo texto visível ou anunciado
// deve ser marcador, dado ou exceção declarada (SC-001).
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/app/App';
import { type Catalogs, I18nProvider, LANGUAGE_NAMES, PRODUCT_NAME } from '../src/shared/i18n';
import { en } from '../src/shared/i18n/messages/en';
import { es } from '../src/shared/i18n/messages/es';
import {
  ADMIN,
  COMMON,
  failure,
  fakeBackend,
  json,
  NEW_PASSWORD,
  PASSWORD,
  PROVISIONAL,
} from './fake-backend';

const AT = '2026-01-01T12:00:00.000Z';
const ATTRIBUTES = [
  'alt',
  'title',
  'placeholder',
  'label',
  'aria-label',
  'aria-description',
  'aria-valuetext',
];

/** Cada mensagem vira `⟦chave {parâmetro}⟧`. */
const markers = (catalog: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(catalog).map(([key, message]) => [
      key,
      `⟦${key} ${(message.match(/\{\w+\}/g) ?? []).join(' ')}⟧`,
    ]),
  );
const PSEUDO = { en: markers(en), es: markers(es) } as Catalogs;

/** Exceções declaradas: fora do catálogo por regra (FR-006) e dados formatados pelo idioma. */
const exceptions = () => [
  PRODUCT_NAME,
  ...Object.values(LANGUAGE_NAMES),
  // Nomes de acesso listados na gestão de contas.
  ADMIN,
  COMMON,
  PROVISIONAL,
  'criada.teste',
  new Intl.DateTimeFormat('en', {
    dateStyle: 'short',
    timeStyle: 'medium',
  }).format(new Date(AT)),
];

function strays(): string[] {
  const texts = [document.title];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode())
    texts.push(node.textContent ?? '');
  for (const element of document.body.querySelectorAll('*')) {
    for (const name of ATTRIBUTES) texts.push(element.getAttribute(name) ?? '');
  }
  return texts.filter((text) => {
    let rest = text;
    // Marcadores podem estar uns dentro dos outros, por causa dos parâmetros.
    for (let previous = ''; previous !== rest;) {
      previous = rest;
      rest = rest.replace(/⟦[^⟦⟧]*⟧/g, ' ');
    }
    for (const exception of exceptions()) rest = rest.replaceAll(exception, ' ');
    return /\p{L}/u.test(rest);
  });
}

describe('regra pseudo', () => {
  let backend: ReturnType<typeof fakeBackend>;
  let health: () => Promise<Response>;
  const seen = new Set<string>();

  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en']);
    backend = fakeBackend();
    health = () => new Promise(() => {});
    vi.stubGlobal('fetch', async (url: string, options?: RequestInit) =>
      url === '/api/health' ? health() : backend.fetch(url, options),
    );
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

  function expectOnlyMarkers() {
    for (const match of document.documentElement.innerHTML.matchAll(/⟦([\w.]+)/g)) {
      seen.add(match[1] as string);
    }
    seen.add(/⟦([\w.]+)/.exec(document.title)?.[1] ?? '');
    expect(strays()).toEqual([]);
  }

  async function show() {
    render(
      <I18nProvider catalogs={PSEUDO}>
        <App />
      </I18nProvider>,
    );
    await advance(0);
  }

  const button = (key: string) => screen.getByRole('button', { name: `⟦${key} ⟧` });

  async function click(key: string) {
    fireEvent.click(button(key));
    await advance(0);
  }

  const inputs = () => [...document.querySelectorAll('input')];
  const type = (values: string[]) =>
    values.forEach((value, index) =>
      fireEvent.change(inputs()[index] as HTMLInputElement, {
        target: { value },
      }),
    );

  async function signIn(name = ADMIN, password = PASSWORD) {
    type([name, password]);
    await click('signIn.submit');
  }

  async function changePassword(current = PASSWORD, confirmation = NEW_PASSWORD) {
    type([current, NEW_PASSWORD, confirmation]);
    await click('password.submit');
  }

  it('o detector reprova um texto fora do catálogo, visível ou anunciado', () => {
    render(
      <p aria-label="Etiqueta">
        ⟦a.b ⟧ solto
        <img src="data:," alt="Imagem" />
      </p>,
    );
    expect(strays()).toEqual(['⟦a.b ⟧ solto', 'Etiqueta', 'Imagem']);
  });

  it('estado verificando, login e recusas', async () => {
    vi.stubGlobal('fetch', () => new Promise(() => {}));
    await show();
    expectOnlyMarkers();
    cleanup();
    vi.stubGlobal('fetch', backend.fetch);
    await show();
    expectOnlyMarkers();
    await signIn(ADMIN, 'errada');
    expectOnlyMarkers();
    for (const [status, code] of [
      [429, 'TRY_LATER'],
      [503, 'STORAGE_UNAVAILABLE'],
      [500, 'INTERNAL_ERROR'],
    ] as const) {
      backend.failures.set('POST /api/session', failure(status, code));
      await signIn();
      expectOnlyMarkers();
    }
  });

  it('acesso não conferido e administrador ausente', async () => {
    health = async () =>
      json({
        backend: 'available',
        administrator: 'missing',
        whatsappIntegration: 'available',
      });
    await show();
    expectOnlyMarkers();
    cleanup();
    backend.failures.set('GET /api/session', failure(503, 'STORAGE_UNAVAILABLE'));
    await show();
    expectOnlyMarkers();
  });

  it('senha provisória, recusas da troca e conta comum', async () => {
    await show();
    await signIn(PROVISIONAL);
    expectOnlyMarkers();
    await changePassword(PASSWORD, 'outra');
    expectOnlyMarkers();
    for (const code of [
      'CURRENT_PASSWORD_INCORRECT',
      'PASSWORD_LENGTH',
      'PASSWORD_EQUALS_NAME',
      'PASSWORD_UNCHANGED',
      'NAME_INVALID',
      'NAME_IN_USE',
    ]) {
      backend.failures.set('PUT /api/session/password', failure(400, code));
      await changePassword();
      expect(screen.getByRole('alert')).toBeTruthy();
      expectOnlyMarkers();
    }
    backend.failures.delete('PUT /api/session/password');
    await changePassword();
    expect(screen.getByRole('status')).toBeTruthy();
    expectOnlyMarkers();
  });

  it('acesso encerrado pelo limite de tentativas e conta comum', async () => {
    await show();
    await signIn(COMMON);
    expectOnlyMarkers();
    backend.failures.set('PUT /api/session/password', failure(401, 'ACCESS_ENDED'));
    await changePassword();
    expectOnlyMarkers();
  });

  for (const [name, answer] of [
    ['disponível', () => json({ backend: 'available', whatsappIntegration: 'available' })],
    [
      'não autenticada',
      () => json({ backend: 'available', whatsappIntegration: 'unauthenticated' }),
    ],
    ['indisponível', () => json({ backend: 'available', whatsappIntegration: 'unavailable' })],
    ['backend sem resposta', () => failure(502, 'X')],
  ] as const) {
    it(`estado das ligações: ${name}`, async () => {
      health = async () => answer();
      await show();
      expectOnlyMarkers();
    });
  }

  it('administrador desconhecido: linha própria no cartão de estado', async () => {
    health = async () =>
      json({ backend: 'available', whatsappIntegration: 'available', administrator: 'unknown' });
    await show();
    expect(screen.getByTestId('administrator-status').textContent).toContain(
      '⟦status.administrator ⟦state.unknown ⟧⟧',
    );
    expectOnlyMarkers();
  });

  for (const state of ['connected', 'connecting', 'disconnected', 'integration_unavailable', 'x']) {
    it(`sessão em ${state}`, async () => {
      backend.current = ADMIN;
      backend.state = state;
      await show();
      expectOnlyMarkers();
    });
  }

  it('pareamento com QR, orientação sem QR e alertas', async () => {
    await show();
    await signIn();
    await click('session.pair');
    expect(screen.getByRole('img')).toBeTruthy();
    expectOnlyMarkers();
    await click('session.disconnect');
    backend.qrAvailable = false;
    await click('session.pair');
    expect(screen.getByRole('status')).toBeTruthy();
    expectOnlyMarkers();
    for (const [status, code] of [
      [409, 'SESSION_ALREADY_CONNECTED'],
      [503, 'INTEGRATION_UNAVAILABLE'],
      [503, 'STORAGE_UNAVAILABLE'],
      [500, 'INTERNAL_ERROR'],
    ] as const) {
      backend.state = 'disconnected';
      await advance(3000);
      backend.pairingFailure = failure(status, code);
      await click('session.pair');
      expect(screen.getByRole('alert')).toBeTruthy();
      expectOnlyMarkers();
    }
  });

  it('avisos vazios e preenchidos', async () => {
    backend.current = ADMIN;
    await show();
    expectOnlyMarkers();
    const entry = { count: 7, lastReceivedAt: AT };
    backend.notices = {
      total: 28,
      lastReceivedAt: AT,
      types: {
        'messages.upsert': entry,
        'connection.update': entry,
        other: entry,
        novo: entry,
      },
    };
    await advance(5000);
    expect(screen.getAllByRole('row').length).toBe(5);
    expectOnlyMarkers();
  });

  it('gestão de contas: lista, criação, estado e nova senha provisória', async () => {
    await show();
    await signIn();
    expectOnlyMarkers();
    const submit = async (name: string) => {
      // Os dois primeiros campos da área do administrador são os da conta nova.
      type([name, PASSWORD]);
      await click('accounts.create');
    };
    await submit('criada.teste');
    expectOnlyMarkers();
    await submit('criada.teste');
    expect(screen.getByRole('alert')).toBeTruthy();
    expectOnlyMarkers();
    const first = (key: string) =>
      screen.getAllByRole('button', { name: `⟦${key} ⟧` })[0] as HTMLElement;
    fireEvent.click(first('accounts.deactivate'));
    await advance(0);
    expect(first('accounts.reactivate')).toBeTruthy();
    expectOnlyMarkers();
    fireEvent.click(first('accounts.newPassword'));
    expectOnlyMarkers();
    fireEvent.change(screen.getByLabelText('⟦accounts.newPassword ⟧'), {
      target: { value: NEW_PASSWORD },
    });
    await click('accounts.savePassword');
    expectOnlyMarkers();
    await click('accounts.cancel');
    fireEvent.change(screen.getByLabelText('⟦accounts.newPassword ⟧'), {
      target: { value: NEW_PASSWORD },
    });
    await click('accounts.savePassword');
    await click('accounts.confirm');
    expectOnlyMarkers();
  });

  it('todas as mensagens do catálogo apareceram em alguma tela', () => {
    expect(Object.keys(en).filter((key) => !seen.has(key))).toEqual([]);
  });
});
