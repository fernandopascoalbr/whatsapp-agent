import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/app/App';
import { ADMIN, COMMON, failure, fakeBackend, NEW_PASSWORD, PASSWORD, PROVISIONAL, QR } from './fake-backend';
import { renderIn } from './render';

/** Rotas que levam senha no corpo; em nenhuma outra ela pode aparecer. */
const WITH_PASSWORD = ['/api/session', '/api/session/password'];
const WHATSAPP = /\/api\/(whatsapp|accounts)/;

describe('acesso por conta', () => {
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
    expect(output).not.toContain('.teste');
    for (const call of backend.calls) {
      expect(call.url).toMatch(/^\/api\/[A-Za-z0-9/?&=_-]+$/);
      if (call.method !== 'GET') expect(call.headers.get('x-requested-with')).toBe('whatsapp-agent');
      if (call.body) expect(call.headers.get('content-type')).toBe('application/json');
      if (!WITH_PASSWORD.includes(call.url)) expect(call.body).not.toContain('SENTINELA');
    }
  });

  const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

  async function show() {
    renderIn('en', <App />);
    await advance(0);
  }

  async function click(name: string) {
    fireEvent.click(screen.getByRole('button', { name }));
    await advance(0);
  }

  const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
  const fill = (label: string, value: string) =>
    fireEvent.change(field(label), { target: { value } });
  const alertText = () => screen.queryByRole('alert')?.textContent ?? null;
  // Pelo botão: o rótulo "Access name" também existe no formulário de conta nova.
  const loginForm = () => screen.queryByRole('button', { name: 'Sign in' });
  const accountName = () => screen.queryByTestId('account-name')?.textContent ?? null;

  async function signIn(name = ADMIN, password = PASSWORD) {
    fill('Access name', name);
    fill('Password', password);
    await click('Sign in');
  }

  async function authenticated(state = 'disconnected') {
    backend.state = state;
    await show();
    await signIn();
  }

  async function changePassword(current = PASSWORD, next = NEW_PASSWORD, confirmation = next) {
    fill('Current password', current);
    fill('New password', next);
    fill('Confirm new password', confirmation);
    await click('Change password');
  }

  const sessionText = () => screen.getByTestId('session-state').textContent;
  const qrImage = () => screen.queryByRole('img', { name: 'Pairing QR code' });

  describe('login', () => {
    it('anônimo: pede nome e senha, e não mostra nem consulta nada protegido', async () => {
      await show();
      expect(field('Password').type).toBe('password');
      expect(screen.queryByTestId('session-state')).toBeNull();
      expect(accountName()).toBeNull();
      await advance(30_000);
      expect(backend.routes()).toEqual(['GET /api/session']);
    });

    it('credenciais corretas entram na área da conta, identificada pelo nome', async () => {
      await authenticated();
      expect(accountName()).toBe(`Signed in as ${ADMIN}`);
      expect(loginForm()).toBeNull();
      expect(sessionText()).toBe('Session: not connected');
    });

    it('com acesso ainda válido, entra direto', async () => {
      backend.current = ADMIN;
      await show();
      expect(sessionText()).toBe('Session: not connected');
    });

    for (const [name, answer, message] of [
      ['INVALID_CREDENTIALS', () => failure(401, 'INVALID_CREDENTIALS'), 'Access denied.'],
      ['TRY_LATER', () => failure(429, 'TRY_LATER'), 'Too many attempts. Try again later.'],
      ['503', () => failure(503, 'STORAGE_UNAVAILABLE'), 'Storage unavailable.'],
      ['400', () => failure(400, 'BAD_REQUEST'), 'Could not sign in.'],
      ['outra falha', () => failure(500, 'INTERNAL_ERROR'), 'Could not sign in.'],
    ] as const) {
      it(`recusa ${name}: informa o motivo, limpa a senha e mantém o nome`, async () => {
        await show();
        backend.failures.set('POST /api/session', answer());
        await signIn();
        expect(alertText()).toBe(message);
        expect(field('Password').value).toBe('');
        expect(field('Access name').value).toBe(ADMIN);
        expect(accountName()).toBeNull();
      });
    }

    it('os campos não têm `name`: nada vai para a URL se o envio escapar do script', async () => {
      await show();
      for (const label of ['Access name', 'Password']) expect(field(label).name).toBe('');
      expect(field('Password').form?.method).toBe('post');
    });

    it('conferindo o acesso com o armazenamento fora: informa, não pede login e tenta de novo', async () => {
      backend.current = ADMIN;
      backend.failures.set('GET /api/session', failure(503, 'STORAGE_UNAVAILABLE'));
      await show();
      expect(alertText()).toBe('Storage unavailable.');
      expect(loginForm()).toBeNull();
      backend.failures.clear();
      await advance(10_000);
      expect(accountName()).toBe(`Signed in as ${ADMIN}`);
      expect(alertText()).toBeNull();
    });

    it('backend sem resposta ao abrir: não expõe detalhes e recupera sozinho', async () => {
      backend.failures.set('GET /api/session', failure(502, 'SENTINELA'));
      await show();
      expect(alertText()).toBe('The operation could not be completed.');
      backend.failures.clear();
      await advance(10_000);
      expect(loginForm()).not.toBeNull();
      expect(alertText()).toBeNull();
    });

    it('armazenamento fora durante o uso de uma conta comum: mantém o acesso e avisa', async () => {
      await show();
      await signIn(COMMON);
      backend.failures.set('GET /api/session', failure(503, 'STORAGE_UNAVAILABLE'));
      await advance(10_000);
      expect(alertText()).toBe('Storage unavailable.');
      expect(accountName()).toBe(`Signed in as ${COMMON}`);
      expect(loginForm()).toBeNull();
      backend.failures.clear();
      await advance(10_000);
      expect(alertText()).toBeNull();
    });
  });

  describe('administrador ausente', () => {
    const notice = () => screen.queryByText(/pnpm admin:create/);

    it('ausente: o aviso cita o comando, sem cadastro pela web', async () => {
      backend.health.administrator = 'missing';
      await show();
      expect(notice()?.getAttribute('role')).toBe('status');
      expect(screen.queryByRole('button', { name: /create|register/i })).toBeNull();
      backend.health.administrator = 'present';
      await advance(10_000);
      expect(notice()).toBeNull();
    });

    for (const [name, value] of [
      ['presente', 'present'],
      ['desconhecido', 'unknown'],
      ['não informado', undefined],
      ['não reconhecido', 'SENTINELA'],
    ] as const) {
      it(`${name}: sem aviso de criação`, async () => {
        backend.health.administrator = value;
        await show();
        expect(notice()).toBeNull();
        expect(loginForm()).not.toBeNull();
      });
    }

    it('backend sem resposta: sem aviso de criação', async () => {
      backend.failures.set('GET /api/health', failure(502, 'X'));
      await show();
      expect(notice()).toBeNull();
    });
  });

  describe('fim do acesso', () => {
    it('sair volta ao login, sem dados da conta, e para as consultas protegidas', async () => {
      await authenticated();
      await click('Sign out');
      expect(field('Password').value).toBe('');
      expect(field('Access name').value).toBe('');
      expect(accountName()).toBeNull();
      const calls = backend.routes().length;
      await advance(30_000);
      expect(backend.routes().length).toBe(calls);
    });

    it('401 em uma consulta de área volta ao login', async () => {
      await authenticated('connected');
      backend.current = undefined;
      await advance(3000);
      expect(loginForm()).not.toBeNull();
      expect(screen.queryByTestId('session-state')).toBeNull();
    });

    it('401 ao parear volta ao login', async () => {
      await authenticated();
      backend.current = undefined;
      await click('Pair');
      expect(loginForm()).not.toBeNull();
    });

    for (const name of [COMMON, PROVISIONAL]) {
      it(`expiração percebida em até 10 s pela consulta do acesso (${name})`, async () => {
        await show();
        await signIn(name);
        backend.current = undefined;
        await advance(10_000);
        expect(loginForm()).not.toBeNull();
        expect(accountName()).toBeNull();
        expect(alertText()).toBeNull();
      });
    }

    it('401 tardio de um pedido da conta anterior não derruba a seguinte', async () => {
      await authenticated();
      let answer: (response: Response) => void = () => {};
      vi.stubGlobal('fetch', (url: string, options?: RequestInit) =>
        url === '/api/whatsapp/session/pairing'
          ? new Promise<Response>((resolve) => (answer = resolve))
          : backend.fetch(url, options),
      );
      await click('Pair');
      await click('Sign out');
      await signIn(COMMON);
      await act(async () => answer(failure(401, 'UNAUTHORIZED')));
      await advance(0);
      expect(accountName()).toBe(`Signed in as ${COMMON}`);
    });
  });

  describe('senha provisória', () => {
    async function provisional() {
      await show();
      await signIn(PROVISIONAL);
    }

    it('mostra somente a troca de senha e sair, sem pedidos a WhatsApp ou contas', async () => {
      await provisional();
      expect(field('Current password').type).toBe('password');
      expect(screen.getByText('Your password is provisional. Change it to continue.')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy();
      expect(screen.queryByTestId('session-state')).toBeNull();
      await advance(30_000);
      expect(backend.routes().filter((route) => WHATSAPP.test(route))).toEqual([]);
    });

    it('trocada a senha, chega à área da conta com o mesmo acesso', async () => {
      await provisional();
      await changePassword();
      expect(screen.getByRole('region', { name: 'WhatsApp' })).toBeTruthy();
      expect(screen.queryByText(/provisional/)).toBeNull();
      expect(backend.count('POST /api/session')).toBe(1);
    });

    it('confirmação diferente é recusada na tela, sem pedido', async () => {
      await provisional();
      await changePassword(PASSWORD, NEW_PASSWORD, 'SENTINELA-outra-senha');
      expect(alertText()).toBe('The new password and its confirmation do not match.');
      expect(backend.count('PUT /api/session/password')).toBe(0);
      for (const label of ['Current password', 'New password', 'Confirm new password']) {
        expect(field(label).value).toBe('');
        expect(field(label).type).toBe('password');
        expect(field(label).name).toBe('');
      }
    });

    for (const [status, code, message] of [
      [400, 'CURRENT_PASSWORD_INCORRECT', 'The current password is incorrect.'],
      [400, 'PASSWORD_LENGTH', 'The password must have 12 to 128 characters.'],
      [400, 'PASSWORD_EQUALS_NAME', 'The password cannot be the same as the access name.'],
      [400, 'PASSWORD_UNCHANGED', 'The new password must be different from the current one.'],
      [429, 'TRY_LATER', 'Too many attempts. Try again later.'],
      [503, 'STORAGE_UNAVAILABLE', 'Storage unavailable.'],
      [400, 'NAME_INVALID', 'The access name must have 3 to 32 characters: letters without accents, digits, dot, hyphen or underscore.'],
      [409, 'NAME_IN_USE', 'This access name is already in use.'],
      [500, 'SENTINELA', 'The operation could not be completed.'],
    ] as const) {
      it(`troca recusada com ${code}: informa o motivo e mantém o acesso`, async () => {
        await provisional();
        backend.failures.set('PUT /api/session/password', failure(status, code));
        await changePassword();
        expect(alertText()).toBe(message);
        expect(field('Current password').value).toBe('');
        expect(accountName()).toBe(`Signed in as ${PROVISIONAL}`);
      });
    }

    for (const [name, current] of [
      ['vazia', ''],
      ['com mais de 128 caracteres', `SENTINELA-${'x'.repeat(128)}`],
    ] as const) {
      it(`senha atual ${name}: informa que está incorreta, limpa os campos e nada muda`, async () => {
        await provisional();
        await changePassword(current);
        expect(alertText()).toBe('The current password is incorrect.');
        for (const label of ['Current password', 'New password', 'Confirm new password']) {
          expect(field(label).value).toBe('');
        }
        expect(accountName()).toBe(`Signed in as ${PROVISIONAL}`);
        expect(backend.count('PUT /api/session/password')).toBe(1);
        expect(backend.accounts.get(PROVISIONAL)).toMatchObject({
          password: PASSWORD,
          passwordChangeRequired: true,
        });
      });
    }

    it('ACCESS_ENDED volta ao login com a mensagem de tentar mais tarde', async () => {
      await provisional();
      backend.failures.set('PUT /api/session/password', failure(401, 'ACCESS_ENDED'));
      await changePassword();
      expect(loginForm()).not.toBeNull();
      expect(accountName()).toBeNull();
      expect(alertText()).toBe('Access ended after too many attempts. Try again later.');
    });

    it('401 sem esse código volta ao login sem mensagem', async () => {
      await provisional();
      backend.current = undefined;
      await changePassword();
      expect(loginForm()).not.toBeNull();
      expect(alertText()).toBeNull();
    });
  });

  describe('troca de senha com senha definitiva', () => {
    for (const name of [ADMIN, COMMON]) {
      it(`confirma a troca e limpa os campos (${name})`, async () => {
        await show();
        await signIn(name);
        await changePassword();
        expect(screen.getByText('Password changed.').getAttribute('role')).toBe('status');
        expect(field('New password').value).toBe('');
        expect(accountName()).toBe(`Signed in as ${name}`);
        expect(backend.accounts.get(name)?.password).toBe(NEW_PASSWORD);
      });
    }
  });

  describe('papéis', () => {
    it('conta comum: com a área de WhatsApp, sem gestão e sem pedidos a ela (US1.7)', async () => {
      await show();
      await signIn(COMMON);
      expect(screen.getByTestId('session-state')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Pair' })).toBeTruthy();
      expect(screen.getByRole('heading', { name: 'Notifications received' })).toBeTruthy();
      expect(screen.queryByRole('region', { name: 'Account management' })).toBeNull();
      await advance(30_000);
      const routes = backend.routes();
      expect(routes.filter((route) => /\/api\/accounts/.test(route))).toEqual([]);
      expect(routes).toContain('GET /api/whatsapp/session');
    });

    it('papel que a interface não conhece é tratado como conta comum', async () => {
      Object.assign(backend.accounts.get(COMMON) as object, { role: 'SENTINELA' });
      await show();
      await signIn(COMMON);
      expect(screen.queryByRole('region', { name: 'Account management' })).toBeNull();
    });

    it('duas contas em sequência: nada da primeira aparece para a segunda (US2.8)', async () => {
      backend.notices = {
        total: 7,
        lastReceivedAt: '2026-01-01T12:00:00.000Z',
        types: { other: { count: 7, lastReceivedAt: '2026-01-01T12:00:00.000Z' } },
      };
      await authenticated();
      await click('Pair');
      await changePassword('SENTINELA-errada');
      await click('Sign out');
      expect(alertText()).toBeNull();
      const calls = backend.routes().length;
      await signIn(COMMON);
      expect(accountName()).toBe(`Signed in as ${COMMON}`);
      expect(document.body.textContent).not.toContain(ADMIN);
      expect(qrImage()).toBeNull();
      expect(screen.queryByRole('table')).toBeNull();
      expect(alertText()).toBeNull();
      await advance(30_000);
      expect(backend.routes().slice(calls).filter((route) => /\/api\/accounts/.test(route))).toEqual([]);
    });

    it('outra conta no mesmo navegador (outra aba): a árvore é refeita', async () => {
      await authenticated();
      await click('Pair');
      backend.current = COMMON;
      await advance(10_000);
      expect(accountName()).toBe(`Signed in as ${COMMON}`);
      expect(qrImage()).toBeNull();
      expect(screen.queryByRole('region', { name: 'Account management' })).toBeNull();
    });
  });

  for (const [state, label] of [
    ['connected', 'connected'],
    ['connecting', 'connecting'],
    ['disconnected', 'not connected'],
    ['integration_unavailable', 'WhatsApp integration unavailable'],
  ] as const) {
    it(`mostra o estado ${state}`, async () => {
      await authenticated(state);
      expect(sessionText()).toBe(`Session: ${label}`);
    });
  }

  it('atualiza o estado a cada 3 s', async () => {
    await authenticated();
    backend.state = 'connected';
    await advance(2900);
    expect(sessionText()).toBe('Session: not connected');
    await advance(100);
    expect(sessionText()).toBe('Session: connected');
  });

  it('parear mostra o QR, renovado a cada 5 s enquanto conectando', async () => {
    await authenticated();
    expect(qrImage()).toBeNull();
    await click('Pair');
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
    await click('Pair');
    backend.state = 'connected';
    await advance(3000);
    expect(qrImage()).toBeNull();
    await advance(20_000);
    expect(backend.count('POST /api/whatsapp/session/pairing')).toBe(1);
    expect((screen.getByRole('button', { name: 'Pair' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('QR esgotado: volta a não conectado e permite parear de novo', async () => {
    await authenticated();
    await click('Pair');
    backend.state = 'disconnected';
    await advance(3000);
    expect(qrImage()).toBeNull();
    await click('Pair');
    expect(qrImage()).not.toBeNull();
  });

  it('sem QR na resposta, orienta a pessoa', async () => {
    await authenticated();
    backend.qrAvailable = false;
    await click('Pair');
    expect(qrImage()).toBeNull();
    expect(screen.getByRole('status').textContent).toContain('QR code not available yet');
  });

  for (const [status, code, message] of [
    [409, 'SESSION_ALREADY_CONNECTED', 'A number is already connected.'],
    [503, 'INTEGRATION_UNAVAILABLE', 'WhatsApp integration unavailable.'],
  ] as const) {
    it(`pareamento recusado (${status}) é informado`, async () => {
      await authenticated();
      backend.pairingFailure = failure(status, code);
      await click('Pair');
      expect(screen.getByRole('alert').textContent).toBe(message);
      expect(qrImage()).toBeNull();
    });
  }

  it('desconectar encerra a renovação do QR e não pareia de novo', async () => {
    await authenticated();
    await click('Pair');
    await click('Disconnect');
    expect(backend.count('DELETE /api/whatsapp/session')).toBe(1);
    expect(sessionText()).toBe('Session: not connected');
    expect(qrImage()).toBeNull();
    await advance(20_000);
    expect(backend.count('POST /api/whatsapp/session/pairing')).toBe(1);
  });

  it('mostra tipo, horário e quantidade dos avisos, atualizados a cada 5 s', async () => {
    await authenticated();
    expect(screen.getByText('No notification received.')).toBeTruthy();
    const at = '2026-01-01T12:00:00.000Z';
    backend.notices = {
      total: 3,
      lastReceivedAt: at,
      types: { 'messages.upsert': { count: 3, lastReceivedAt: at } },
    };
    await advance(5000);
    const cells = screen.getAllByRole('cell').map((cell) => cell.textContent);
    const when = new Intl.DateTimeFormat('en', { dateStyle: 'short', timeStyle: 'medium' });
    expect(cells).toEqual(['New messages', when.format(new Date(at)), '3']);
  });

  describe('alertas', () => {
    const SESSION = 'GET /api/whatsapp/session';
    const PAIRING = 'POST /api/whatsapp/session/pairing';
    const NOTICES = 'GET /api/whatsapp/notices';
    const GENERIC = 'The operation could not be completed.';
    const UNAVAILABLE = 'WhatsApp integration unavailable.';
    const alertText = () => screen.queryByRole('alert')?.textContent ?? null;
    const unavailable = () => failure(503, 'INTEGRATION_UNAVAILABLE');

    it('409 na renovação automática do QR não gera alerta: o estado seguinte prevalece', async () => {
      await authenticated();
      await click('Pair');
      await advance(4000);
      backend.state = 'connected';
      backend.failures.set(PAIRING, failure(409, 'SESSION_ALREADY_CONNECTED'));
      await advance(1000);
      expect(backend.count(PAIRING)).toBe(2);
      expect(alertText()).toBeNull();
      await advance(1000);
      expect(sessionText()).toBe('Session: connected');
      await advance(20_000);
      expect(alertText()).toBeNull();
    });

    for (const [name, route, interval] of [
      ['de estado', SESSION, 3000],
      ['de avisos', NOTICES, 5000],
    ] as const) {
      it(`o alerta da consulta ${name} some quando ela volta a funcionar`, async () => {
        await authenticated();
        backend.failures.set(route, failure(500, 'INTERNAL'));
        await advance(interval);
        expect(alertText()).toBe(GENERIC);
        backend.failures.delete(route);
        await advance(interval);
        expect(alertText()).toBeNull();
      });
    }

    it('o alerta da renovação do QR some quando ela volta a funcionar', async () => {
      await authenticated();
      await click('Pair');
      backend.failures.set(PAIRING, unavailable());
      await advance(5000);
      expect(alertText()).toBe(UNAVAILABLE);
      backend.failures.delete(PAIRING);
      await advance(5000);
      expect(alertText()).toBeNull();
    });

    it('o alerta da renovação do QR some quando a renovação deixa de ser necessária', async () => {
      await authenticated();
      await click('Pair');
      backend.failures.set(PAIRING, unavailable());
      await advance(5000);
      backend.state = 'disconnected';
      await advance(1000);
      expect(sessionText()).toBe('Session: not connected');
      expect(alertText()).toBeNull();
    });

    it('o sucesso de outra consulta não apaga o alerta da que continua falhando', async () => {
      await authenticated();
      backend.failures.set(NOTICES, failure(500, 'INTERNAL'));
      await advance(5000);
      await advance(4000);
      expect(alertText()).toBe(GENERIC);
    });

    it('ao passar a conectado não resta alerta do botão Pair', async () => {
      await authenticated();
      backend.failures.set(PAIRING, failure(409, 'SESSION_ALREADY_CONNECTED'));
      await click('Pair');
      expect(alertText()).toBe('A number is already connected.');
      backend.state = 'connected';
      await advance(3000);
      expect(sessionText()).toBe('Session: connected');
      expect(alertText()).toBeNull();
    });

    it('ao passar a conectado não resta alerta da renovação do QR', async () => {
      await authenticated();
      await click('Pair');
      backend.failures.set(PAIRING, unavailable());
      await advance(5000);
      backend.state = 'connected';
      await advance(1000);
      expect(sessionText()).toBe('Session: connected');
      expect(alertText()).toBeNull();
    });

    for (const [button, route, state] of [
      ['Pair', PAIRING, 'disconnected'],
      ['Disconnect', 'DELETE /api/whatsapp/session', 'connected'],
      ['Sign out', 'DELETE /api/session', 'disconnected'],
    ] as const) {
      it(`o erro de ${button} permanece apesar das consultas periódicas`, async () => {
        await authenticated(state);
        backend.failures.set(route, unavailable());
        await click(button);
        expect(alertText()).toBe(UNAVAILABLE);
        await advance(3000);
        expect(alertText()).toBe(UNAVAILABLE);
        backend.failures.set(NOTICES, failure(500, 'INTERNAL'));
        await advance(5000);
        backend.failures.delete(NOTICES);
        await advance(15_000);
        expect(alertText()).toBe(UNAVAILABLE);
      });
    }

    it('uma nova ação limpa o erro da anterior', async () => {
      await authenticated();
      backend.failures.set(PAIRING, unavailable());
      await click('Pair');
      backend.failures.delete(PAIRING);
      await click('Pair');
      expect(alertText()).toBeNull();
      expect(qrImage()).not.toBeNull();
    });

    it('armazenamento fora: a consulta de avisos vira alerta e some quando volta, com sessão e pareamento intactos', async () => {
      await authenticated();
      await click('Pair');
      backend.failures.set(NOTICES, failure(503, 'STORAGE_UNAVAILABLE'));
      await advance(5000);
      expect(alertText()).toBe('Storage unavailable.');
      expect(sessionText()).toBe('Session: connecting');
      expect(qrImage()).not.toBeNull();
      await click('Disconnect');
      expect(sessionText()).toBe('Session: not connected');
      await click('Pair');
      expect(qrImage()).not.toBeNull();
      backend.failures.delete(NOTICES);
      await advance(5000);
      expect(alertText()).toBeNull();
      expect(screen.getByText('No notification received.')).toBeTruthy();
    });
  });
});
