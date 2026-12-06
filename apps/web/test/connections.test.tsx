// Interface por conta (spec 004): nome da conta em toda chamada protegida, troca de conta em outra
// aba, aviso de privacidade, confirmação da redefinição e prazos de 125 s.
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/app/App';
import { ADMIN, COMMON, failure, fakeBackend, NEW_PASSWORD, PASSWORD, PROVISIONAL, QR } from './fake-backend';
import { renderIn } from './render';

describe('conexões por conta', () => {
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
  const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
  const fill = (label: string, value: string) =>
    fireEvent.change(field(label), { target: { value } });
  const alertText = () => screen.queryByRole('alert')?.textContent ?? null;
  const accountName = () => screen.queryByTestId('account-name')?.textContent ?? null;
  const qrImage = () => screen.queryByRole('img', { name: 'Pairing QR code' });
  const loginForm = () => screen.queryByRole('button', { name: 'Sign in' });

  async function click(name: string | RegExp, root: Pick<typeof screen, 'getByRole'> = screen) {
    fireEvent.click(root.getByRole('button', { name }));
    await advance(0);
  }

  async function enter(name = ADMIN) {
    renderIn('en', <App />);
    await advance(0);
    fill('Access name', name);
    fill('Password', PASSWORD);
    await click('Sign in');
  }

  /** Pedidos protegidos feitos, com o nome da conta que levaram. */
  const protectedCalls = () =>
    backend.calls.filter((call) => /^\/api\/(whatsapp|accounts|session)/.test(call.url));

  describe('nome da conta nas chamadas (US2.7)', () => {
    it('toda chamada protegida leva o nome da tela, menos GET /api/session', async () => {
      await enter();
      await click('Pair');
      await click('Disconnect');
      await advance(30_000);
      for (const call of protectedCalls()) {
        const route = `${call.method} ${call.url}`;
        if (route === 'POST /api/session' || route === 'GET /api/session') {
          expect(call.headers.get('x-account-name')).toBeNull();
        } else expect(call.headers.get('x-account-name'), route).toBe(ADMIN);
      }
      expect(backend.count('GET /api/whatsapp/session')).toBeGreaterThan(0);
    });

    it('a conta comum leva o próprio nome, também na troca de senha e ao sair', async () => {
      await enter(COMMON);
      fill('Current password', PASSWORD);
      fill('New password', NEW_PASSWORD);
      fill('Confirm new password', NEW_PASSWORD);
      await click('Change password');
      await click('Sign out');
      for (const route of ['PUT /api/session/password', 'DELETE /api/session']) {
        const call = backend.calls.find((found) => `${found.method} ${found.url}` === route);
        expect(call?.headers.get('x-account-name')).toBe(COMMON);
      }
    });
  });

  describe('troca de conta em outra aba', () => {
    it('descarta QR code, estado, avisos e alertas e mostra B em até 10 s', async () => {
      backend.notices = {
        total: 3,
        lastReceivedAt: '2026-01-01T12:00:00.000Z',
        types: { other: { count: 3, lastReceivedAt: '2026-01-01T12:00:00.000Z' } },
      };
      await enter();
      await click('Pair');
      backend.failures.set('GET /api/whatsapp/notices', failure(503, 'STORAGE_UNAVAILABLE'));
      await advance(5000);
      expect(qrImage()).not.toBeNull();
      expect(alertText()).not.toBeNull();
      backend.failures.delete('GET /api/whatsapp/notices');
      backend.current = COMMON;
      await advance(10_000);
      expect(accountName()).toBe(`Signed in as ${COMMON}`);
      expect(qrImage()).toBeNull();
      expect(alertText()).toBeNull();
      expect(screen.queryByRole('table')).toBeNull();
      expect(screen.getByTestId('session-state').textContent).toBe('Session: not connected');
      expect(document.body.textContent).not.toContain(ADMIN);
    });

    it('sem acesso em outra aba, mostra o login em até 10 s, sem dados de A', async () => {
      await enter();
      await click('Pair');
      backend.current = undefined;
      await advance(10_000);
      expect(loginForm()).not.toBeNull();
      expect(qrImage()).toBeNull();
      expect(accountName()).toBeNull();
    });

    it('resposta atrasada de A depois da troca não aparece em B', async () => {
      await enter();
      let answer: (response: Response) => void = () => {};
      vi.stubGlobal('fetch', (url: string, options?: RequestInit) =>
        url === '/api/whatsapp/session/pairing'
          ? new Promise<Response>((resolve) => (answer = resolve))
          : backend.fetch(url, options),
      );
      await click('Pair');
      backend.current = COMMON;
      await advance(5000);
      expect(accountName()).toBe(`Signed in as ${COMMON}`);
      await act(async () =>
        answer(new Response(JSON.stringify({ state: 'connecting', qrCode: QR(99) }))),
      );
      await advance(0);
      expect(qrImage()).toBeNull();
      expect(document.body.textContent).not.toContain(ADMIN);
    });

    const actions: [string, () => Promise<void>][] = [
      ['parear', () => click('Pair')],
      ['desconectar', () => click('Disconnect')],
      [
        'trocar a senha',
        async () => {
          fill('Current password', PASSWORD);
          fill('New password', NEW_PASSWORD);
          fill('Confirm new password', NEW_PASSWORD);
          await click('Change password');
        },
      ],
      [
        'criar conta',
        async () => {
          fill('Access name', 'criada.teste');
          fill('Provisional password', PASSWORD);
          await click('Create account');
        },
      ],
      ['desativar', () => click('Deactivate', within(screen.getByRole('listitem', { name: COMMON })))],
      [
        'redefinir a senha',
        async () => {
          const row = within(screen.getByRole('listitem', { name: COMMON }));
          await click('New provisional password', row);
          fill('New provisional password', NEW_PASSWORD);
          await click('Save provisional password', row);
          await click('Confirm and set password', row);
        },
      ],
    ];
    for (const [name, act_] of actions) {
      it(`ACCOUNT_CHANGED ao ${name}: descarta a tela e confere o acesso na hora, sem alerta`, async () => {
        await enter();
        // Outra aba entrou com a conta comum: o cookie agora é dela.
        backend.current = COMMON;
        const before = backend.count('GET /api/session');
        await act_();
        expect(backend.count('GET /api/session')).toBeGreaterThan(before);
        expect(accountName()).toBe(`Signed in as ${COMMON}`);
        expect(alertText()).toBeNull();
        expect(qrImage()).toBeNull();
        expect(backend.states.get(COMMON)).toBeUndefined();
        expect(backend.accounts.get(COMMON)?.password).toBe(PASSWORD);
        expect(backend.accounts.get('criada.teste')).toBeUndefined();
      });
    }
  });

  describe('aviso de privacidade (FR-009)', () => {
    it('traz todos os itens antes de parear, e some com o número conectado', async () => {
      await enter(COMMON);
      const notice = screen.getByRole('region', { name: 'Before you pair' });
      expect(within(notice).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
        'The messages of the paired number start reaching this environment.',
        'The platform keeps a copy of the messages (text and images) of individual chats and groups for 30 days.',
        'Whoever administers the machine has technical access to the stored data and the local session data.',
        'Setting a new password for your account by the administrator disconnects your WhatsApp and seals the history: it stops being shown.',
        'Edited messages and "delete for everyone" are not reflected in the copy.',
        'The notification log stays visible to whoever signs in with the new password.',
        'Deactivating your account keeps the reception and the log.',
        'You can remove the device at any time from your phone.',
      ]);
      expect(backend.count('POST /api/whatsapp/session/pairing')).toBe(0);
      backend.states.set(COMMON, 'connected');
      await advance(3000);
      expect(screen.queryByRole('region', { name: 'Before you pair' })).toBeNull();
    });
  });

  describe('aviso de privacidade ampliado vale como aceite (US1, FR-004)', () => {
    it('o pareamento envia inboxVersion e o aviso mostra a retenção da conexão', async () => {
      backend.inbox.policyVersion = 3;
      backend.inbox.retentionDays = 45;
      await enter(COMMON);
      expect(screen.getByText(/for 45 days\./)).toBeTruthy();
      await click('Pair');
      const call = backend.calls.find((c) => c.url === '/api/whatsapp/session/pairing');
      expect(JSON.parse(call?.body ?? '{}')).toEqual({ inboxVersion: 3 });
    });

    it('o mesmo texto para o administrador e para a conta comum', async () => {
      await enter(COMMON);
      const first = screen.getByRole('region', { name: 'Before you pair' }).textContent;
      cleanup();
      backend = fakeBackend();
      vi.stubGlobal('fetch', backend.fetch);
      await enter(ADMIN);
      expect(screen.getByRole('region', { name: 'Before you pair' }).textContent).toBe(first);
    });
  });

  describe('redefinição da senha pelo administrador (US4.2, US4.9)', () => {
    const reset = async (name: string) => {
      const row = within(screen.getByRole('listitem', { name }));
      await click('New provisional password', row);
      fill('New provisional password', NEW_PASSWORD);
      await click('Save provisional password', row);
      return row;
    };
    const resets = () => backend.count('PUT /api/accounts/password');

    for (const name of [COMMON, PROVISIONAL]) {
      it(`só age depois da confirmação, com o mesmo texto para ${name}`, async () => {
        await enter();
        const row = await reset(name);
        expect(row.getByText(/disconnects the WhatsApp of this account/).textContent).toBe(
          'Setting a new provisional password disconnects the WhatsApp of this account. Any existing history will no longer be shown. Continue?',
        );
        expect(resets()).toBe(0);
        await click('Confirm and set password', row);
        expect(resets()).toBe(1);
        expect(row.getByRole('status').textContent).toBe('Provisional password set.');
      });
    }

    it('cancelar não envia nada e descarta a senha digitada', async () => {
      await enter();
      const row = await reset(COMMON);
      expect(document.activeElement).toBe(row.getByRole('button', { name: 'Cancel' }));
      await click('Cancel', row);
      expect(resets()).toBe(0);
      expect(field('New provisional password').value).toBe('');
      expect(backend.accounts.get(COMMON)?.password).toBe(PASSWORD);
    });

    it('integração indisponível: recusa informada, sem mudar a senha', async () => {
      await enter();
      backend.failures.set('PUT /api/accounts/password', failure(503, 'INTEGRATION_UNAVAILABLE'));
      const row = await reset(COMMON);
      await click('Confirm and set password', row);
      expect(row.getByRole('alert').textContent).toBe('WhatsApp integration unavailable.');
      expect(backend.accounts.get(COMMON)?.password).toBe(PASSWORD);
    });
  });

  describe('prazo de 125 s', () => {
    /** Pedidos que não respondem, mas obedecem ao cancelamento do prazo. */
    function hang(route: string) {
      vi.stubGlobal('fetch', (url: string, options: RequestInit = {}) =>
        `${options.method ?? 'GET'} ${url}` === route
          ? new Promise<Response>((_, reject) =>
              options.signal?.addEventListener('abort', () => reject(new Error('prazo'))),
            )
          : backend.fetch(url, options),
      );
    }

    it('parear espera até 125 s e então informa a falha', async () => {
      await enter();
      hang('POST /api/whatsapp/session/pairing');
      await click('Pair');
      await advance(124_000);
      expect(alertText()).toBeNull();
      expect(screen.getByRole('button', { name: 'Pair' }).hasAttribute('disabled')).toBe(true);
      await advance(1500);
      expect(alertText()).toBe('The operation could not be completed.');
    });

    it('desconectar espera até 125 s', async () => {
      await enter();
      hang('DELETE /api/whatsapp/session');
      await click('Disconnect');
      await advance(124_000);
      expect(alertText()).toBeNull();
      await advance(1500);
      expect(alertText()).toBe('The operation could not be completed.');
    });

    it('redefinir espera até 125 s', async () => {
      await enter();
      hang('PUT /api/accounts/password');
      const row = within(screen.getByRole('listitem', { name: COMMON }));
      await click('New provisional password', row);
      fill('New provisional password', NEW_PASSWORD);
      await click('Save provisional password', row);
      await click('Confirm and set password', row);
      await advance(124_000);
      expect(row.queryByRole('alert')).toBeNull();
      await advance(1500);
      expect(row.getByRole('alert').textContent).toBe('The operation could not be completed.');
    });

    it('a renovação do QR code não envia pedido com outro pendente', async () => {
      await enter();
      await click('Pair');
      expect(backend.count('POST /api/whatsapp/session/pairing')).toBe(1);
      hang('POST /api/whatsapp/session/pairing');
      await advance(60_000);
      // Um pedido de renovação ficou pendente: nenhum outro sai enquanto ele não termina.
      expect(backend.count('POST /api/whatsapp/session/pairing')).toBe(1);
    });
  });
});
