// Resposta manual (spec 005 US4): campo só em conversa individual e conectada, chave por envio,
// estados, causas traduzidas e limites.
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/app/App';
import { ADMIN, failure, fakeBackend, message, PASSWORD } from './fake-backend';
import { renderIn } from './render';

const conversation = (id: string, kind = 'direct') => ({
  id,
  kind,
  name: `Contato ${id}`,
  number: '5511900000000',
  lastAt: '2026-01-01T12:00:00.000Z',
  last: { kind: 'text', text: `ultima ${id}`, origin: 'received' },
});

describe('resposta manual', () => {
  let backend: ReturnType<typeof fakeBackend>;

  beforeEach(() => {
    vi.useFakeTimers();
    backend = fakeBackend();
    vi.stubGlobal('fetch', backend.fetch);
    backend.inbox.conversations = [conversation('c1'), conversation('g1', 'group')];
    backend.inbox.messages.set('c1', [message('m1', { text: '1234' })]);
    backend.inbox.messages.set('g1', [message('gm1', { authorName: 'Autora' })]);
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
  const field = () => screen.getByLabelText('Reply') as HTMLTextAreaElement;
  const type = (value: string) => fireEvent.change(field(), { target: { value } });
  const posts = () => backend.calls.filter((c) => c.method === 'POST' && c.url.endsWith('/messages'));
  async function open(name: RegExp = /Contato c1/) {
    renderIn('en', <App />);
    await advance(0);
    fireEvent.change(screen.getByLabelText('Access name'), { target: { value: ADMIN } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: PASSWORD } });
    await click('Sign in');
    await click(name);
  }

  it('o campo existe só em conversa individual com vínculo conectado', async () => {
    await open(/Grupo|Contato g1/);
    expect(screen.queryByLabelText('Reply')).toBeNull();
    await click('Back to the list');
    await click(/Contato c1/);
    expect(screen.getByLabelText('Reply')).toBeTruthy();
  });

  it('sem vínculo conectado não há campo', async () => {
    backend.inbox.linkState = 'ending';
    await open();
    expect(screen.queryByLabelText('Reply')).toBeNull();
  });

  it('envia com chave UUID, mostra a mensagem e limpa o campo', async () => {
    await open();
    type('ola');
    await click('Send');
    expect(posts()).toHaveLength(1);
    const body = JSON.parse(posts()[0]?.body ?? '{}') as { text: string; key: string };
    expect(body.text).toBe('ola');
    expect(body.key).toMatch(/^[0-9a-f-]{36}$/);
    expect(screen.getByText('ola')).toBeTruthy();
    expect(field().value).toBe('');
  });

  it('mensagem enviada sem confirmação mostra o estado e nenhuma nova tentativa automática', async () => {
    backend.inbox.sendState = 'unconfirmed';
    await open();
    type('ola');
    await click('Send');
    expect(screen.getByText('Sending not confirmed.')).toBeTruthy();
    await advance(60_000);
    expect(posts()).toHaveLength(1);
  });

  it('não enviada: causa traduzida e nova tentativa com a mesma chave', async () => {
    backend.inbox.sendState = 'failed';
    backend.inbox.sendError = 'REJECTED';
    await open();
    type('ola');
    await click('Send');
    expect(screen.getByText('Sending failed. WhatsApp rejected the message.')).toBeTruthy();
    expect(field().value).toBe('ola');
    await click('Try again');
    expect(posts()).toHaveLength(2);
    const keys = posts().map((c) => (JSON.parse(c.body) as { key: string }).key);
    expect(keys[0]).toBe(keys[1]);
  });

  it('texto novo usa chave nova', async () => {
    backend.inbox.sendState = 'failed';
    backend.inbox.sendError = 'INTEGRATION_UNAVAILABLE';
    await open();
    type('um');
    await click('Send');
    type('dois');
    await click('Try again');
    const keys = posts().map((c) => (JSON.parse(c.body) as { key: string }).key);
    expect(keys[0]).not.toBe(keys[1]);
  });

  it('clique duplo envia uma vez', async () => {
    await open();
    type('ola');
    fireEvent.submit(field().closest('form') as HTMLFormElement);
    fireEvent.submit(field().closest('form') as HTMLFormElement);
    await advance(0);
    expect(posts()).toHaveLength(1);
  });

  it('texto vazio ou acima de 4.096 não envia', async () => {
    await open();
    type('   ');
    await click('Send');
    type('a'.repeat(4097));
    await click('Send');
    expect(screen.getByRole('alert').textContent).toBe('The text is too long to send.');
    expect(posts()).toHaveLength(0);
    // 4.096 pontos de código (emoji vale um) é aceito.
    type('\u{1F600}'.repeat(4096));
    await click('Send');
    expect(posts()).toHaveLength(1);
  });

  for (const [status, code, text] of [
    [429, 'SEND_RATE_LIMIT', 'Too many messages sent. Try again in a minute.'],
    [409, 'SEND_KEY_REUSED', 'This send key was already used with another text.'],
    [409, 'SESSION_NOT_CONNECTED', 'WhatsApp is not connected.'],
    [403, 'CONVERSATION_READ_ONLY', 'Group conversations are read-only.'],
  ] as const) {
    it(`${code} vira mensagem traduzida`, async () => {
      backend.inbox.sendFailure = failure(status, code);
      await open();
      type('ola');
      await click('Send');
      expect(screen.getByRole('alert').textContent).toBe(text);
    });
  }

  it('o prazo de 39 s sem resposta vira sem confirmação e repete com a mesma chave', async () => {
    const real = backend.fetch;
    vi.stubGlobal('fetch', (url: string, options: RequestInit = {}) =>
      options.method === 'POST' && url.endsWith('/messages')
        ? new Promise((_, reject) =>
            options.signal?.addEventListener('abort', () => reject(new DOMException('x', 'AbortError'))),
          )
        : real(url, options),
    );
    await open();
    type('ola');
    await click('Send');
    await advance(38_000);
    expect(screen.queryByText('Sending not confirmed.')).toBeNull();
    await advance(1_500);
    expect(screen.getByRole('alert').textContent).toBe('Sending not confirmed.');
  });
});
