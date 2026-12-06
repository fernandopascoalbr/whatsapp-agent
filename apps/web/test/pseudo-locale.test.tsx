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
  message,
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

  it('caixa de entrada: aceite, conversas, mensagens, contatos e mídias', { timeout: 20_000 }, async () => {
    URL.createObjectURL = () => 'blob:sintetico';
    URL.revokeObjectURL = () => {};
    const { inbox } = backend;
    inbox.accepted = false;
    inbox.collecting = false;
    inbox.sealedAt = AT;
    await show();
    await signIn();
    expectOnlyMarkers();
    for (const code of [
      'ACCEPT_VERSION_OUTDATED',
      'CONFIRMATION_REQUIRED',
      'CONVERSATION_READ_ONLY',
      'SESSION_NOT_CONNECTED',
      'SEND_KEY_REUSED',
      'SEND_RATE_LIMIT',
    ]) {
      backend.failures.set('POST /api/inbox/accept', failure(409, code));
      await click('inbox.notice.accept');
      expect(screen.getByRole('alert')).toBeTruthy();
      expectOnlyMarkers();
    }
    backend.failures.delete('POST /api/inbox/accept');
    await click('inbox.notice.accept');
    // Listas vazias.
    expectOnlyMarkers();
    await click('inbox.tab.contacts');
    expectOnlyMarkers();
    await click('inbox.tab.media');
    expectOnlyMarkers();
    // Com dados sintéticos sem letras: nomes e textos são dados, não catálogo.
    const row = (id: string, extra: object = {}) => ({
      id,
      kind: 'direct',
      name: '1234',
      number: null,
      lastAt: AT,
      last: { kind: 'text', text: '5678', origin: 'received' },
      ...extra,
    });
    inbox.conversations = [
      row('c1'),
      row('g1', { kind: 'group', name: null, last: { kind: 'image', text: null, origin: 'phone' } }),
      row('v1', { name: null, last: null, lastAt: null }),
      ...Array.from({ length: 30 }, (_, n) => row(`p${n}`)),
    ];
    const kinds = ['image', 'audio', 'video', 'document', 'sticker', 'location', 'contact', 'unsupported'];
    inbox.messages.set('c1', [
      message('s1', { origin: 'platform', text: '1', send: { state: 'sending' } }),
      message('s2', { origin: 'platform', text: '2', send: { state: 'failed' } }),
      ...['INTEGRATION_UNAVAILABLE', 'REJECTED', 'outro'].map((error, n) =>
        message(`e${n}`, { origin: 'platform', text: '2', send: { state: 'failed', error } }),
      ),
      message('s3', { origin: 'platform', text: '3', send: { state: 'unconfirmed' } }),
      message('t1', { origin: 'phone', text: '4', truncated: true }),
      message('ag1', { origin: 'agent', text: '6' }),
      message('i1', { kind: 'image', text: null, image: { state: 'stored', width: 2, height: 2 } }),
      message('i2', { kind: 'image', text: null, image: { state: 'stored' } }),
      ...['too_large', 'quota', 'not_delivered', 'not_image', 'dimensions', 'outro'].map((reason, n) =>
        message(`r${n}`, { kind: 'image', text: null, image: { state: 'not_stored', reason } }),
      ),
      ...kinds.map((kind) => message(`k${kind}`, { kind, text: '9', bytes: 2048 })),
      ...Array.from({ length: 12 }, (_, n) => message(`f${n}`, { text: '5' })),
    ]);
    inbox.messages.set('g1', [message('gm', { text: '8', authorName: null, authorNumber: null })]);
    inbox.images.add('i1');
    inbox.messages.set('v1', []);
    inbox.contacts = [{ id: 'k1', conversationId: 'c1', name: null, number: null }];
    inbox.media = kinds
      .filter((kind) => kind !== 'unsupported')
      .map((kind) => ({
        messageId: `m${kind}`,
        conversationId: 'c1',
        kind,
        bytes: 10,
        caption: '7',
        at: AT,
        imageState: null,
      }));
    await advance(10_000);
    expectOnlyMarkers();
    await click('inbox.tab.contacts');
    expectOnlyMarkers();
    await click('inbox.tab.conversations');
    expectOnlyMarkers();
    await click('inbox.more');
    expectOnlyMarkers();
    for (let index = 0; index < 3; index += 1) {
      fireEvent.click(document.querySelectorAll('ul button')[index] as HTMLElement);
      await advance(0);
      expectOnlyMarkers();
      await click('inbox.back');
    }
    fireEvent.click(document.querySelectorAll('ul button')[0] as HTMLElement);
    await advance(0);
    await click('inbox.older');
    expectOnlyMarkers();
    const field = screen.getByLabelText('⟦inbox.compose.label ⟧');
    fireEvent.change(field, { target: { value: '1'.repeat(4097) } });
    await click('inbox.compose.send');
    expectOnlyMarkers();
    fireEvent.change(field, { target: { value: '12' } });
    inbox.sendState = 'failed';
    inbox.sendError = 'REJECTED';
    await click('inbox.compose.send');
    expectOnlyMarkers();
    await click('inbox.compose.retry');
    expectOnlyMarkers();
    inbox.messages.delete('c1');
    await advance(10_000);
    expectOnlyMarkers();
    await click('inbox.back');
    await click('inbox.tab.media');
    expectOnlyMarkers();
    await click('inbox.kind.audio');
    expectOnlyMarkers();
    await click('inbox.media.all');
    await click('inbox.tab.settings');
    expectOnlyMarkers();
    const days = screen.getByLabelText('⟦inbox.settings.days ⟧');
    fireEvent.change(days, { target: { value: '0' } });
    await click('inbox.settings.save');
    expectOnlyMarkers();
    fireEvent.change(days, { target: { value: '5' } });
    await click('inbox.settings.save');
    expectOnlyMarkers();
    await click('inbox.settings.cancel');
    await click('inbox.settings.erase');
    expectOnlyMarkers();
    await click('inbox.settings.confirm');
    expectOnlyMarkers();
    fireEvent.change(screen.getByLabelText('⟦inbox.settings.days ⟧'), { target: { value: '60' } });
    await click('inbox.settings.save');
    expectOnlyMarkers();
    await click('inbox.tab.conversations');
  });

  it('agente de IA: aviso, pausa, provedores e configuração', { timeout: 20_000 }, async () => {
    const { agent } = backend;
    agent.overview.pausedReason = 'auth';
    agent.tokens.set('openai', 'x');
    agent.unreadable.add('openai');
    await show();
    await signIn();
    expectOnlyMarkers();
    await click('agent.pause.resume');
    expectOnlyMarkers();
    agent.overview.pausedReason = 'token_unreadable';
    await advance(10_000);
    expectOnlyMarkers();
    await click('agent.notice.accept');
    expectOnlyMarkers();
    await click('agent.tab.providers');
    expectOnlyMarkers();
    agent.available = false;
    await advance(15_000);
    expectOnlyMarkers();
    agent.available = true;
    await advance(15_000);
    const token = screen.getAllByLabelText(/agent\.providers\.token/)[0] as HTMLElement;
    fireEvent.change(token, { target: { value: 'curto' } });
    fireEvent.click(screen.getAllByRole('button', { name: /agent\.providers\.save/ })[0] as HTMLElement);
    await advance(0);
    expectOnlyMarkers();
    for (const code of [
      'AI_TOKEN_REJECTED',
      'AI_PROVIDER_UNAVAILABLE',
      'AI_KEY_MISSING',
      'AGENT_NOT_READY',
      'DRAFT_NOT_AVAILABLE',
    ]) {
      agent.tokenFailure = failure(422, code);
      fireEvent.change(screen.getAllByLabelText(/agent\.providers\.token/)[0] as HTMLElement, {
        target: { value: 'SENTINELA-token-longo' },
      });
      fireEvent.click(screen.getAllByRole('button', { name: /agent\.providers\.save/ })[0] as HTMLElement);
      await advance(0);
      expect(screen.getAllByRole('alert').length).toBeGreaterThan(0);
      expectOnlyMarkers();
    }
    agent.tokenFailure = undefined;
    fireEvent.change(screen.getAllByLabelText(/agent\.providers\.token/)[0] as HTMLElement, {
      target: { value: 'SENTINELA-token-longo' },
    });
    fireEvent.click(screen.getAllByRole('button', { name: /agent\.providers\.save/ })[0] as HTMLElement);
    await advance(0);
    expectOnlyMarkers();
    fireEvent.click(screen.getAllByRole('button', { name: /agent\.providers\.remove/ })[0] as HTMLElement);
    await advance(0);
    expectOnlyMarkers();
    await click('agent.tab.settings');
    expectOnlyMarkers();
    fireEvent.change(screen.getByLabelText('⟦agent.settings.prompt ⟧'), { target: { value: '1'.repeat(4001) } });
    await click('agent.settings.save');
    expectOnlyMarkers();
    fireEvent.change(screen.getByLabelText('⟦agent.settings.prompt ⟧'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('⟦agent.settings.timezone ⟧'), { target: { value: 'Marte' } });
    await click('agent.settings.save');
    expectOnlyMarkers();
    fireEvent.change(screen.getByLabelText('⟦agent.settings.timezone ⟧'), { target: { value: 'UTC' } });
    fireEvent.change(screen.getByLabelText('⟦agent.settings.model ⟧'), { target: { value: '1'.repeat(101) } });
    await click('agent.settings.save');
    expectOnlyMarkers();
    fireEvent.change(screen.getByLabelText('⟦agent.settings.model ⟧'), { target: { value: '' } });
    fireEvent.click(screen.getAllByRole('button', { name: /agent\.settings\.removeRange/ })[0] as HTMLElement);
    await advance(0);
    expectOnlyMarkers();
    const start = () => screen.getAllByLabelText(/agent\.settings\.start/)[0] as HTMLElement;
    fireEvent.change(start(), { target: { value: 'x' } });
    await click('agent.settings.save');
    expectOnlyMarkers();
    fireEvent.change(start(), { target: { value: '00:00' } });
    await click('agent.settings.save');
    expectOnlyMarkers();
    agent.overview.pausedReason = null;
    agent.overview.enabled = true;
    await advance(10_000);
    expectOnlyMarkers();
    agent.saveFailure = failure(409, 'AGENT_NOT_READY');
    await click('agent.settings.save');
    expectOnlyMarkers();
  });

  it('agente de IA: pendentes, registro e marca manual', { timeout: 20_000 }, async () => {
    const first = async (key: string) => {
      fireEvent.click(screen.getAllByRole('button', { name: `⟦${key} ⟧` })[0] as HTMLElement);
      await advance(0);
    };
    const { agent, inbox } = backend;
    agent.overview.accepted = true;
    agent.drafts = [1, 2, 3].map((n) => ({
      id: `d${n}`,
      conversationId: 'c1',
      text: String(n),
      createdAt: AT,
      expiresAt: AT,
    }));
    const states = 'waiting calling draft dispatching sent failed ignored cancelled rejected expired obsolete'.split(' ');
    const reasons =
      'group manual off paused no_accept no_token account_disabled not_linked sealed out_of_window before_activation not_text owner_replied limit stale rule_changed empty too_long auth quota timeout unavailable invalid_response interrupted send_failed replaced user'.split(
        ' ',
      );
    agent.runs = [
      ...states.map((state, n) => ({ id: `s${n}`, conversationId: 'c1', state, reason: null, mode: 'approval', at: AT })),
      ...reasons.map((reason, n) => ({
        id: `r${n}`,
        conversationId: 'c1',
        state: 'ignored',
        reason,
        mode: 'automatic',
        at: AT,
      })),
    ];
    inbox.accepted = true;
    const direct = { id: 'c1', kind: 'direct', name: '1234', number: null, contactId: 'k1', manual: false, lastAt: AT, last: null };
    inbox.conversations = [direct];
    inbox.contacts = [{ id: 'k1', conversationId: 'c1', name: '1234', number: null, manual: false }];
    inbox.messages.set('c1', [message('m1', { text: '1' })]);
    await show();
    await signIn();
    await click('agent.tab.drafts');
    expectOnlyMarkers();
    fireEvent.change(screen.getAllByLabelText('⟦agent.drafts.text ⟧')[0] as HTMLElement, { target: { value: '' } });
    await first('agent.drafts.approve');
    expectOnlyMarkers();
    fireEvent.change(screen.getAllByLabelText('⟦agent.drafts.text ⟧')[0] as HTMLElement, { target: { value: '7' } });
    agent.approveFailure = failure(409, 'DRAFT_NOT_AVAILABLE');
    await first('agent.drafts.approve');
    expectOnlyMarkers();
    agent.approveFailure = undefined;
    await first('agent.drafts.approve');
    expectOnlyMarkers();
    await first('agent.drafts.reject');
    expectOnlyMarkers();
    agent.drafts = Array.from({ length: 31 }, (_, n) => ({
      id: `x${n}`,
      conversationId: 'c1',
      text: '1',
      createdAt: AT,
      expiresAt: AT,
    }));
    await advance(10_000);
    expectOnlyMarkers();
    await click('agent.drafts.more');
    agent.drafts = [];
    await click('agent.tab.runs');
    expectOnlyMarkers();
    await click('agent.runs.more');
    expectOnlyMarkers();
    agent.runs = [];
    await click('agent.tab.drafts');
    expectOnlyMarkers();
    await click('agent.tab.runs');
    expectOnlyMarkers();
    await click('inbox.tab.conversations');
    await click('inbox.tab.contacts');
    expectOnlyMarkers();
    fireEvent.click(screen.getByLabelText('⟦inbox.manual.filter ⟧'));
    await advance(0);
    expectOnlyMarkers();
    fireEvent.click(screen.getByLabelText('⟦inbox.manual.filter ⟧'));
    await advance(0);
    fireEvent.click(screen.getByRole('button', { name: /inbox\.manual\.mark/ }));
    await advance(0);
    expectOnlyMarkers();
    fireEvent.click(screen.getByRole('button', { name: /^⟦inbox\.manual\.unmark/ }));
    await advance(0);
    fireEvent.click(screen.getByRole('button', { name: /^1234/ }));
    await advance(0);
    fireEvent.click(screen.getByRole('button', { name: '⟦inbox.manual.mark ⟧' }));
    await advance(0);
    expectOnlyMarkers();
    await click('inbox.back');
    await click('inbox.tab.conversations');
    expectOnlyMarkers();
  });

  it('todas as mensagens do catálogo apareceram em alguma tela', () => {
    expect(Object.keys(en).filter((key) => !seen.has(key))).toEqual([]);
  });
});
