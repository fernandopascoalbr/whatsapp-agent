// Mídias da caixa de entrada (spec 005, US5): filtro, atalho, imagem por URL de objeto.
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/app/App';
import { ADMIN, fakeBackend, message, PASSWORD } from './fake-backend';
import { renderIn } from './render';

const AT = '2026-01-01T12:00:00.000Z';
const media = (id: string, kind: string, extra: Record<string, unknown> = {}) => ({
  messageId: id,
  conversationId: 'c1',
  kind,
  bytes: 2048,
  caption: null,
  at: AT,
  imageState: null,
  ...extra,
});

describe('mídias da caixa de entrada', () => {
  let backend: ReturnType<typeof fakeBackend>;
  const create = vi.fn(() => 'blob:sintetico-1');
  const revoke = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers();
    backend = fakeBackend();
    vi.stubGlobal('fetch', backend.fetch);
    URL.createObjectURL = create;
    URL.revokeObjectURL = revoke;
    create.mockClear();
    revoke.mockClear();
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
    await click('Media');
  }

  it('filtra por tipo e abre a conversa pelo atalho', async () => {
    backend.inbox.media = [media('i1', 'image'), media('d1', 'document', { caption: 'relatorio' })];
    backend.inbox.messages.set('c1', [message('d1', { text: 'na conversa' })]);
    await enter();
    expect(screen.getByText('relatorio')).toBeTruthy();
    await click('Document');
    expect(backend.routes()).toContain('GET /api/inbox/media?limit=30&kind=document');
    await click('Open conversation');
    expect(screen.getByText('na conversa')).toBeTruthy();
  });

  it('imagem vem com x-account-name, vira URL de objeto e é revogada ao sair', async () => {
    backend.inbox.media = [media('i1', 'image', { imageState: 'stored' })];
    backend.inbox.images.add('i1');
    await enter();
    const call = backend.calls.find((c) => c.url === '/api/inbox/images/i1');
    expect(call?.headers.get('x-account-name')).toBe(ADMIN);
    const image = screen.getByRole('img', { name: 'Received image' }) as HTMLImageElement;
    expect(image.src).toBe('blob:sintetico-1');
    for (const img of document.querySelectorAll('img')) {
      expect(img.getAttribute('src')).not.toMatch(/\/api\//);
    }
    await click('Contacts');
    expect(revoke).toHaveBeenCalledWith('blob:sintetico-1');
  });

  it('tipos sem arquivo mostram tipo, tamanho e legenda', async () => {
    backend.inbox.media = [media('a1', 'audio', { caption: 'legenda sintetica' })];
    await enter();
    const item = screen.getByText('legenda sintetica').closest('li') as HTMLElement;
    expect(item.textContent).toContain('Audio');
    expect(screen.getByText('2,048 bytes')).toBeTruthy();
    expect(screen.getByText('legenda sintetica')).toBeTruthy();
    expect(document.querySelector('img')).toBeNull();
  });
});
