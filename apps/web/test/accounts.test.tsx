import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/app/App';
import {
  ADMIN,
  COMMON,
  CREATED_AT,
  failure,
  fakeBackend,
  NEW_PASSWORD,
  PASSWORD,
  PROVISIONAL,
} from './fake-backend';
import { renderIn } from './render';

/** Rotas que levam senha no corpo; em nenhuma outra ela pode aparecer. */
const WITH_PASSWORD = [
  '/api/session',
  '/api/session/password',
  '/api/accounts',
  '/api/accounts/password',
];
const CREATED = 'criada.teste';
const PROVISIONAL_PASSWORD = 'SENTINELA-senha-provisoria';
const DATE = new Intl.DateTimeFormat('en', {
  dateStyle: 'short',
  timeStyle: 'medium',
}).format(new Date(CREATED_AT));

describe('gestão de contas', () => {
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
      // Nomes e senhas vão no corpo, nunca na URL.
      expect(call.url).toMatch(/^\/api\/[A-Za-z0-9/?&=_-]+$/);
      if (call.method !== 'GET')
        expect(call.headers.get('x-requested-with')).toBe('whatsapp-agent');
      if (!WITH_PASSWORD.includes(call.url)) expect(call.body).not.toContain('SENTINELA');
    }
  });

  const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

  async function press(element: HTMLElement) {
    fireEvent.click(element);
    await advance(0);
  }

  const click = (name: string) => press(screen.getByRole('button', { name }));
  const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
  const fill = (label: string, value: string) =>
    fireEvent.change(field(label), { target: { value } });

  async function signIn(name = ADMIN, password = PASSWORD) {
    fill('Access name', name);
    fill('Password', password);
    await click('Sign in');
  }

  async function open() {
    renderIn('en', <App />);
    await advance(0);
    await signIn();
  }

  const panel = () => within(screen.getByRole('region', { name: 'Account management' }));
  const row = (name: string) => within(panel().getByRole('listitem', { name }));
  const names = () =>
    panel()
      .getAllByRole('listitem')
      .map((item) => item.getAttribute('aria-label'));
  const alertText = () => panel().queryByRole('alert')?.textContent ?? null;
  const statusText = () => panel().queryByRole('status')?.textContent ?? null;

  async function create(name = CREATED, password = PROVISIONAL_PASSWORD) {
    fill('Access name', name);
    fill('Provisional password', password);
    await click('Create account');
  }

  /** Define a senha; a redefinição só age depois da confirmação (FR-010). */
  async function reset(name: string, password = PROVISIONAL_PASSWORD, confirm = true) {
    if (!screen.queryByLabelText('New provisional password')) {
      await press(row(name).getByRole('button', { name: 'New provisional password' }));
    }
    fill('New provisional password', password);
    await press(row(name).getByRole('button', { name: 'Save provisional password' }));
    if (confirm) await press(row(name).getByRole('button', { name: 'Confirm and set password' }));
  }

  it('lista nome, papel, estado e criação, sem ações na linha do administrador', async () => {
    backend.accounts.get(COMMON)!.disabled = true;
    await open();
    expect(names()).toEqual([ADMIN, COMMON, PROVISIONAL]);
    const administrator = panel().getByRole('listitem', { name: ADMIN });
    for (const part of [ADMIN, 'Role: administrator', 'active', `Created: ${DATE}`]) {
      expect(administrator.textContent).toContain(part);
    }
    expect(row(ADMIN).queryAllByRole('button')).toEqual([]);
    const common = panel().getByRole('listitem', { name: COMMON });
    expect(common.textContent).toContain('Role: common account');
    expect(common.textContent).toContain('disabled');
    expect(row(COMMON).getByRole('button', { name: 'Reactivate' })).toBeTruthy();
    expect(row(PROVISIONAL).getByRole('button', { name: 'Deactivate' })).toBeTruthy();
  });

  it('a lista que falha vira alerta e volta sozinha', async () => {
    backend.failures.set('GET /api/accounts', failure(503, 'STORAGE_UNAVAILABLE'));
    await open();
    expect(screen.getByRole('alert').textContent).toBe('Storage unavailable.');
    expect(panel().queryAllByRole('listitem')).toEqual([]);
    backend.failures.delete('GET /api/accounts');
    await advance(10_000);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(names()).toHaveLength(3);
  });

  it('cria a conta, que aparece na lista, e limpa os campos', async () => {
    await open();
    await create();
    expect(names()).toContain(CREATED);
    expect(statusText()).toBe('Account created.');
    expect(field('Access name').value).toBe('');
    expect(field('Provisional password').value).toBe('');
    expect(field('Provisional password').type).toBe('password');
    const sent = backend.calls.find(
      (call) => `${call.method} ${call.url}` === 'POST /api/accounts',
    );
    expect(JSON.parse(sent!.body)).toEqual({
      name: CREATED,
      password: PROVISIONAL_PASSWORD,
    });
  });

  for (const [title, name, password, message] of [
    [
      'nome em uso, com outras maiúsculas',
      COMMON.toUpperCase(),
      PROVISIONAL_PASSWORD,
      'This access name is already in use.',
    ],
    [
      'nome fora das regras',
      'a b',
      PROVISIONAL_PASSWORD,
      'The access name must have 3 to 32 characters: letters without accents, digits, dot, hyphen or underscore.',
    ],
    ['senha curta', CREATED, 'SENTINELA', 'The password must have 12 to 128 characters.'],
    [
      'senha igual ao nome',
      'sentinela.igual',
      'SENTINELA.IGUAL',
      'The password cannot be the same as the access name.',
    ],
  ] as const) {
    it(`recusa a criação: ${title}`, async () => {
      await open();
      await create(name, password);
      expect(alertText()).toBe(message);
      expect(statusText()).toBeNull();
      expect(names()).toHaveLength(3);
      expect(field('Access name').value).toBe(name);
      expect(field('Provisional password').value).toBe('');
    });
  }

  it('resposta perdida na criação: repetir avisa nome em uso, sem conta duplicada', async () => {
    await open();
    vi.stubGlobal('fetch', async (url: string, options: RequestInit = {}) => {
      const response = await backend.fetch(url, options);
      if (url === '/api/accounts' && options.method === 'POST') throw new TypeError('sem resposta');
      return response;
    });
    await create();
    expect(alertText()).toBe('The operation could not be completed.');
    expect(field('Provisional password').value).toBe('');
    expect(names()).toContain(CREATED);
    vi.stubGlobal('fetch', backend.fetch);
    await create();
    expect(alertText()).toBe('This access name is already in use.');
    expect(names().filter((name) => name === CREATED)).toHaveLength(1);
  });

  it('desativa e reativa', async () => {
    await open();
    await press(row(COMMON).getByRole('button', { name: 'Deactivate' }));
    expect(backend.accounts.get(COMMON)?.disabled).toBe(true);
    expect(panel().getByRole('listitem', { name: COMMON }).textContent).toContain('disabled');
    await press(row(COMMON).getByRole('button', { name: 'Reactivate' }));
    expect(backend.accounts.get(COMMON)?.disabled).toBe(false);
    expect(row(COMMON).getByRole('button', { name: 'Deactivate' })).toBeTruthy();
    expect(alertText()).toBeNull();
  });

  it('uma recusa ao mudar o estado aparece na linha', async () => {
    await open();
    backend.failures.set('PUT /api/accounts/status', failure(503, 'STORAGE_UNAVAILABLE'));
    await press(row(COMMON).getByRole('button', { name: 'Deactivate' }));
    expect(row(COMMON).getByRole('alert').textContent).toBe('Storage unavailable.');
    expect(row(COMMON).getByRole('button', { name: 'Deactivate' })).toBeTruthy();
  });

  it('define nova senha provisória, limpando o campo na recusa e fechando no sucesso', async () => {
    await open();
    const toggle = () => row(COMMON).getByRole('button', { name: 'New provisional password' });
    expect(screen.queryByLabelText('New provisional password')).toBeNull();
    await reset(COMMON, 'SENTINELA');
    expect(row(COMMON).getByRole('alert').textContent).toBe(
      'The password must have 12 to 128 characters.',
    );
    expect(field('New provisional password').value).toBe('');
    await reset(COMMON);
    expect(screen.queryByLabelText('New provisional password')).toBeNull();
    expect(row(COMMON).getByRole('status').textContent).toBe('Provisional password set.');
    expect(row(COMMON).queryByRole('alert')).toBeNull();
    expect(document.activeElement).toBe(toggle());
    expect(backend.accounts.get(COMMON)).toMatchObject({
      password: PROVISIONAL_PASSWORD,
      passwordChangeRequired: true,
    });
  });

  it('fechar o formulário de nova senha descarta o que foi digitado', async () => {
    await open();
    const toggle = () => row(COMMON).getByRole('button', { name: 'New provisional password' });
    await press(toggle());
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    fill('New provisional password', PROVISIONAL_PASSWORD);
    await press(toggle());
    expect(screen.queryByLabelText('New provisional password')).toBeNull();
    await press(toggle());
    expect(field('New provisional password').value).toBe('');
  });

  it('acesso encerrado durante a gestão volta ao login, sem nada da gestão', async () => {
    await open();
    backend.current = undefined;
    await create();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Account management' })).toBeNull();
    const before = backend.count('GET /api/accounts');
    await advance(30_000);
    expect(backend.count('GET /api/accounts')).toBe(before);
  });

  // SC-005: criar a conta, sair, entrar com a provisória, trocar e chegar à área da conta.
  it('a pessoa entra com a provisória recebida, troca a senha e chega à área da conta', async () => {
    await open();
    await create();
    await click('Sign out');
    await signIn(CREATED, PROVISIONAL_PASSWORD);
    expect(screen.getByText('Your password is provisional. Change it to continue.')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Account management' })).toBeNull();
    fill('Current password', PROVISIONAL_PASSWORD);
    fill('New password', NEW_PASSWORD);
    fill('Confirm new password', NEW_PASSWORD);
    await click('Change password');
    expect(screen.getByTestId('account-name').textContent).toBe(`Signed in as ${CREATED}`);
    expect(screen.getByRole('region', { name: 'WhatsApp' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Account management' })).toBeNull();
    await click('Sign out');
    await signIn(CREATED, NEW_PASSWORD);
    expect(screen.getByRole('region', { name: 'WhatsApp' })).toBeTruthy();
  });
});
