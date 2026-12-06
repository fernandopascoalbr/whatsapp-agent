// Caixa de entrada (spec 005): aceite, conversas, mensagens, marcadores e atualização periódica.
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/app/App';
import { ADMIN, COMMON, failure, fakeBackend, message, PASSWORD } from './fake-backend';
import { renderIn } from './render';

const AT = '2026-01-01T12:00:00.000Z';
const conversation = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  kind: 'direct',
  name: `Contato ${id}`,
  number: '5511900000000',
  lastAt: AT,
  last: { kind: 'text', text: `ultima ${id}`, origin: 'received' },
  ...extra,
});

describe('caixa de entrada', () => {
  let backend: ReturnType<typeof fakeBackend>;

  beforeEach(() => {
    vi.useFakeTimers();
    backend = fakeBackend();
    vi.stubGlobal('fetch', backend.fetch);
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
  const click = async (name: string | RegExp) => {
    fireEvent.click(screen.getByRole('button', { name }));
    await advance(0);
  };
  async function enter() {
    renderIn('en', <App />);
    await advance(0);
    fireEvent.change(screen.getByLabelText('Access name'), { target: { value: ADMIN } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: PASSWORD } });
    await click('Sign in');
  }
  const listed = () => backend.routes().filter((r) => r.includes('/api/inbox/conversations?'));

  it('sem aceite só há informação e botão; aceitar libera a lista', async () => {
    backend.inbox.accepted = false;
    backend.inbox.conversations = [conversation('c1')];
    await enter();
    expect(screen.getByText('Before you use the inbox')).toBeTruthy();
    expect(screen.queryByText('Contato c1')).toBeNull();
    expect(listed()).toEqual([]);
    await click('Accept and continue');
    expect(backend.routes()).toContain('POST /api/inbox/accept');
    expect(screen.getByText('Contato c1')).toBeTruthy();
  });

  it('versão antiga do aceite: recusa vira alerta e a tela segue só com a informação', async () => {
    backend.inbox.accepted = false;
    backend.inbox.policyVersion = 2;
    await enter();
    backend.failures.set('POST /api/inbox/accept', failure(409, 'ACCEPT_VERSION_OUTDATED'));
    await click('Accept and continue');
    expect(screen.getByRole('alert').textContent).toContain('notice changed');
    expect(screen.getByText('Before you use the inbox')).toBeTruthy();
  });

  it('lista, abre, mostra marcadores e pede as mais antigas', async () => {
    backend.inbox.conversations = [
      conversation('c1', { name: null }),
      conversation('g1', { kind: 'group', name: 'Grupo g1', number: null }),
    ];
    backend.inbox.messages.set('c1', [
      message('m1', { origin: 'phone', text: 'do celular' }),
      message('m2', { kind: 'unsupported', text: null }),
      message('m3', { kind: 'image', text: null, image: { state: 'not_stored', reason: 'too_large' } }),
      ...Array.from({ length: 35 }, (_, i) => message(`o${i}`)),
    ]);
    backend.inbox.messages.set('g1', [
      message('gm1', { authorName: 'Autora', authorNumber: '5511911111111' }),
    ]);
    await enter();
    // Contato sem nome mostra o número.
    expect(screen.getByText('5511900000000')).toBeTruthy();
    const fields = document.querySelectorAll('input').length;
    await click(/5511900000000/);
    expect(screen.getByText('do celular')).toBeTruthy();
    expect(screen.getByText('Sent from the phone')).toBeTruthy();
    expect(screen.getByText('Unsupported message type')).toBeTruthy();
    expect(screen.getByText('Image not stored: too large')).toBeTruthy();
    expect(screen.queryByText('texto o34')).toBeNull();
    await click('Show older messages');
    expect(screen.getByText('texto o34')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Show older messages' })).toBeNull();
    expect(document.querySelectorAll('input').length).toBe(fields);
    await click('Back to the list');
    await click(/Grupo g1/);
    expect(screen.getByText('Autora')).toBeTruthy();
    expect(screen.getByText('Group conversations are read-only.')).toBeTruthy();
    expect(document.querySelectorAll('input').length).toBe(fields);
  });

  it('consulta a cada 10 s e mostra a mensagem nova em até 10 s', async () => {
    backend.inbox.conversations = [conversation('c1')];
    backend.inbox.messages.set('c1', [message('m1', { text: 'primeira' })]);
    await enter();
    await click(/Contato c1/);
    const before = backend.routes().filter((r) => r.includes('/messages')).length;
    backend.inbox.messages.set('c1', [message('m2', { text: 'segunda' }), message('m1', { text: 'primeira' })]);
    await advance(10_000);
    expect(screen.getByText('segunda')).toBeTruthy();
    expect(backend.routes().filter((r) => r.includes('/messages')).length).toBe(before + 1);
  });

  it('conversa que some mostra indisponível, sem alerta de erro', async () => {
    backend.inbox.conversations = [conversation('c1')];
    backend.inbox.messages.set('c1', [message('m1')]);
    await enter();
    await click(/Contato c1/);
    backend.inbox.messages.delete('c1');
    await advance(10_000);
    expect(screen.getByText('This conversation is unavailable.')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('contatos abrem a conversa', async () => {
    backend.inbox.contacts = [{ id: 'k1', conversationId: 'c1', name: null, number: '5511922222222' }];
    backend.inbox.messages.set('c1', [message('m1', { text: 'oi' })]);
    await enter();
    await click('Contacts');
    await click('5511922222222');
    expect(screen.getByText('oi')).toBeTruthy();
  });

  it('troca de conta (ACCOUNT_CHANGED) descarta os dados da tela', async () => {
    backend.inbox.conversations = [conversation('c1')];
    await enter();
    expect(screen.getByText('Contato c1')).toBeTruthy();
    // Outra aba entrou com a conta comum: o cookie agora é dela.
    backend.current = COMMON;
    backend.inbox.conversations = [];
    await advance(10_000);
    expect(screen.queryByText('Contato c1')).toBeNull();
    expect(screen.getByTestId('account-name').textContent).toBe(`Signed in as ${COMMON}`);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('401 volta ao login', async () => {
    await enter();
    backend.current = undefined;
    await advance(10_000);
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy();
  });
});
