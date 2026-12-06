// Backend simulado sobre /api/, com dados sintéticos para todos os estados das telas.
import { test as base, expect, type Page } from '@playwright/test';
import { en } from '../src/shared/i18n/messages/en';
import { es } from '../src/shared/i18n/messages/es';

export { expect };

export type Locale = 'en' | 'es';
export const LOCALES: Locale[] = ['en', 'es'];
export const CATALOGS = { en, es };
export const PASSWORD = 'senha-sintetica-atual';

export interface Identity {
  name: string;
  role: 'administrator' | 'common';
  passwordChangeRequired: boolean;
}

/** Contas sintéticas; os nomes têm o tamanho máximo, para o leiaute. */
export const ACCOUNTS = {
  administrator: {
    name: 'administrador.sintetico_00000001',
    role: 'administrator',
    passwordChangeRequired: false,
  },
  common: { name: 'conta.comum.sintetica_0000000002', role: 'common', passwordChangeRequired: false },
  provisional: { name: 'conta.nova', role: 'common', passwordChangeRequired: true },
} satisfies Record<string, Identity>;
const AT = '2026-01-01T23:59:59.000Z';

export interface ManagedAccount {
  name: string;
  role: Identity['role'];
  status: 'active' | 'disabled';
  createdAt: string;
}

/** Nome de 32 caracteres largos e sem ponto de quebra: o pior caso do leiaute. */
export const WIDE_NAME = 'W'.repeat(32);

const managed = (): ManagedAccount[] =>
  [...Object.values(ACCOUNTS), { name: WIDE_NAME, role: 'common' as const }].map(
    ({ name, role }) => ({
      name,
      role,
      status: name === WIDE_NAME ? 'disabled' : 'active',
      createdAt: AT,
    }),
  );

/** QR sintético: PNG de 1 ponto escuro, ampliado pela página. */
export const QR =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==';

const NOTICES = {
  total: 3_703_704,
  lastReceivedAt: AT,
  types: Object.fromEntries(
    ['messages.upsert', 'connection.update', 'other'].map((type) => [
      type,
      { count: 1_234_568, lastReceivedAt: AT },
    ]),
  ),
};

/** Caixa de entrada simulada (spec 005): dados sintéticos de todos os tipos de mensagem. */
export interface FakeInbox {
  accepted: boolean;
  collecting: boolean;
  retentionDays: number;
  sealedAt: string | null;
  linkState: string | null;
  conversations: object[];
  messages: Record<string, object[]>;
  contacts: object[];
  media: object[];
  sent: { text: string; key: string }[];
  retentionPuts: { days: number; confirm?: boolean }[];
  erased: number;
}

const message = (id: string, extra: object = {}) => ({
  id,
  origin: 'received',
  kind: 'text',
  text: '1234',
  truncated: false,
  at: AT,
  authorName: null,
  authorNumber: null,
  bytes: null,
  image: null,
  send: null,
  ...extra,
});

const conversation = (id: string, extra: object = {}) => ({
  id,
  kind: 'direct',
  name: 'C'.repeat(32),
  number: null,
  lastAt: AT,
  last: { kind: 'text', text: '5678', origin: 'received' },
  ...extra,
});

const filledInbox = (): Partial<FakeInbox> => ({
  conversations: [conversation('c1'), conversation('g1', { kind: 'group', name: 'G'.repeat(32) })],
  messages: {
    c1: [
      message('m1', { origin: 'platform', text: '2', send: { state: 'sending' } }),
      message('m2', { origin: 'platform', text: '3', send: { state: 'failed', error: 'REJECTED' } }),
      message('m3', { origin: 'platform', text: '4', send: { state: 'unconfirmed' } }),
      message('m4', { origin: 'phone', text: 'W'.repeat(200), truncated: true }),
      message('m5', { kind: 'image', text: null, image: { state: 'not_stored', reason: 'too_large' } }),
      ...['audio', 'video', 'document', 'sticker', 'location', 'contact', 'unsupported'].map((kind) =>
        message(`k${kind}`, { kind, text: '9', bytes: 2048 }),
      ),
    ],
    g1: [message('gm', { authorName: 'A'.repeat(32), text: '8' })],
  },
  contacts: [{ id: 'k1', conversationId: 'c1', name: 'K'.repeat(32), number: null }],
  media: [
    { messageId: 'kaudio', conversationId: 'c1', kind: 'audio', bytes: 2048, caption: '7', at: AT, imageState: null },
  ],
});

export interface FakeApi {
  inbox: FakeInbox;
  /** Preenche a caixa de entrada com conversas, mensagens, contatos e mídias. */
  fillInbox(): void;
  /** `null`: o backend não responde. */
  health: { whatsappIntegration: string; storage: string; administrator?: string } | null;
  /** A conta do acesso em vigor; `undefined` sem acesso. */
  account: Identity | undefined;
  accessFailure: { status: number; code: string } | undefined;
  logins: number;
  accounts: ManagedAccount[];
  session: string;
  qr: string | null;
  pairingFailure: { status: number; code: string } | undefined;
  noticesFailure: { status: number; code: string } | undefined;
  notices: unknown;
  requests: string[];
  fill(): void;
}

async function install(page: Page): Promise<FakeApi> {
  const api: FakeApi = {
    health: { whatsappIntegration: 'available', storage: 'available', administrator: 'present' },
    account: undefined,
    accessFailure: undefined,
    logins: 0,
    accounts: managed(),
    session: 'disconnected',
    qr: QR,
    pairingFailure: undefined,
    noticesFailure: undefined,
    notices: { total: 0, lastReceivedAt: null, types: {} },
    requests: [],
    inbox: {
      accepted: true,
      collecting: true,
      retentionDays: 30,
      sealedAt: null,
      linkState: 'linked',
      conversations: [],
      messages: {},
      contacts: [],
      media: [],
      sent: [],
      retentionPuts: [],
      erased: 0,
    },
    fillInbox() {
      Object.assign(api.inbox, filledInbox());
    },
    fill() {
      api.notices = NOTICES;
    },
  };
  page.on('request', (request) => api.requests.push(request.url()));
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const key = `${request.method()} ${path}`;
    const json = (body: unknown, status = 200) => route.fulfill({ status, json: body });
    const empty = () => route.fulfill({ status: 204 });
    const refuse = (status: number, code: string) => json({ error: { code } }, status);

    if (path === '/api/health') {
      return api.health ? json({ backend: 'available', ...api.health }) : refuse(502, 'X');
    }
    if (key === 'POST /api/session') {
      api.logins += 1;
      const { name, password } = request.postDataJSON() as { name: string; password: string };
      const found = Object.values(ACCOUNTS).find((one) => one.name === name);
      if (!found || password !== PASSWORD) return refuse(401, 'INVALID_CREDENTIALS');
      api.account = { ...found };
      return json(api.account);
    }
    if (api.accessFailure) return refuse(api.accessFailure.status, api.accessFailure.code);
    const account = api.account;
    if (!account) return refuse(401, 'UNAUTHORIZED');
    // Toda rota protegida, menos `GET /api/session`, leva o nome da conta que a tela mostra.
    if (key !== 'GET /api/session' && request.headers()['x-account-name'] !== account.name) {
      return refuse(409, 'ACCOUNT_CHANGED');
    }
    switch (key) {
      case 'GET /api/session':
        return json(account);
      case 'DELETE /api/session':
        api.account = undefined;
        return empty();
      case 'PUT /api/session/password': {
        const input = request.postDataJSON() as { currentPassword: string };
        if (input.currentPassword !== PASSWORD) return refuse(400, 'CURRENT_PASSWORD_INCORRECT');
        account.passwordChangeRequired = false;
        return empty();
      }
    }
    if (account.passwordChangeRequired) return refuse(403, 'PASSWORD_CHANGE_REQUIRED');
    if (path.startsWith('/api/accounts') && account.role !== 'administrator') {
      return refuse(403, 'FORBIDDEN');
    }
    const { inbox } = api;
    const page = (items: object[]) => json({ items, next: null });
    const thread = /^\/api\/inbox\/conversations\/([^/]+)\/messages$/.exec(path);
    if (key === 'GET /api/inbox') {
      return json({
        policyVersion: 1,
        accepted: inbox.accepted,
        collecting: inbox.collecting,
        retentionDays: inbox.retentionDays,
        sealedAt: inbox.sealedAt,
        linkState: inbox.linkState,
      });
    }
    if (key === 'POST /api/inbox/accept') {
      inbox.accepted = true;
      return empty();
    }
    if (key === 'GET /api/inbox/conversations') return page(inbox.conversations);
    if (key === 'GET /api/inbox/contacts') return page(inbox.contacts);
    if (key === 'GET /api/inbox/media') return page(inbox.media);
    if (thread && request.method() === 'GET') {
      return page(inbox.messages[decodeURIComponent(thread[1] as string)] ?? []);
    }
    if (thread && request.method() === 'POST') {
      const input = request.postDataJSON() as { text: string; key: string };
      inbox.sent.push(input);
      return json(message(`s${inbox.sent.length}`, { origin: 'platform', text: input.text, send: { state: 'sent' } }));
    }
    if (key === 'PUT /api/inbox/retention') {
      const input = request.postDataJSON() as { days: number; confirm?: boolean };
      inbox.retentionPuts.push(input);
      if (input.days < inbox.retentionDays && input.confirm !== true) {
        return refuse(409, 'CONFIRMATION_REQUIRED');
      }
      inbox.retentionDays = input.days;
      return empty();
    }
    if (key === 'DELETE /api/inbox/history') {
      inbox.erased += 1;
      inbox.conversations = [];
      return empty();
    }
    switch (key) {
      case 'GET /api/whatsapp/session':
        return json({ state: api.session });
      case 'POST /api/whatsapp/session/pairing':
        if (api.pairingFailure) return refuse(api.pairingFailure.status, api.pairingFailure.code);
        api.session = 'connecting';
        return json({ state: 'connecting', qrCode: api.qr });
      case 'DELETE /api/whatsapp/session':
        api.session = 'disconnected';
        return empty();
      case 'GET /api/whatsapp/notices':
        if (api.noticesFailure) return refuse(api.noticesFailure.status, api.noticesFailure.code);
        return json(api.notices);
      case 'GET /api/accounts':
        return json({ accounts: api.accounts });
      case 'POST /api/accounts': {
        const { name } = request.postDataJSON() as { name: string };
        if (api.accounts.some((one) => one.name.toLowerCase() === name.toLowerCase())) {
          return refuse(409, 'NAME_IN_USE');
        }
        api.accounts.push({ name, role: 'common', status: 'active', createdAt: AT });
        return route.fulfill({ status: 201 });
      }
      case 'PUT /api/accounts/status': {
        const input = request.postDataJSON() as Pick<ManagedAccount, 'name' | 'status'>;
        const target = api.accounts.find((one) => one.name === input.name);
        if (!target) return refuse(404, 'NOT_FOUND');
        target.status = input.status;
        return empty();
      }
      case 'PUT /api/accounts/password':
        return empty();
      default:
        return refuse(404, 'NOT_FOUND');
    }
  });
  return api;
}

export const test = base.extend<{ api: FakeApi }>({
  api: async ({ page }, use) => use(await install(page)),
});

type Key = keyof typeof en;

/** Texto do catálogo no idioma, com os parâmetros preenchidos. */
export const text = (locale: Locale, key: Key, params: Record<string, string> = {}) =>
  CATALOGS[locale][key].replace(/\{(\w+)\}/g, (match, name: string) => params[name] ?? match);

export const button = (page: Page, locale: Locale, key: Key) =>
  page.getByRole('button', { name: text(locale, key), exact: true });

export async function signIn(
  page: Page,
  locale: Locale,
  name: string = ACCOUNTS.administrator.name,
  password = PASSWORD,
) {
  await page.getByLabel(text(locale, 'signIn.name')).fill(name);
  await page.getByLabel(text(locale, 'signIn.password'), { exact: true }).fill(password);
  await button(page, locale, 'signIn.submit').click();
}

export async function changePassword(page: Page, locale: Locale, current = PASSWORD) {
  const field = (key: Key) => page.getByLabel(text(locale, key), { exact: true });
  await field('password.current').fill(current);
  await field('password.new').fill('senha-sintetica-nova');
  await field('password.confirm').fill('senha-sintetica-nova');
  await button(page, locale, 'password.submit').click();
}

export interface Screen {
  name: string;
  open(page: Page, api: FakeApi, locale: Locale): Promise<void>;
}

const signedIn =
  (account: Identity, prepare: (api: FakeApi) => void = () => {}) =>
  async (page: Page, api: FakeApi, locale: Locale) => {
    api.account = { ...account };
    prepare(api);
    await page.goto('/');
    await expect(button(page, locale, 'account.signOut')).toBeVisible();
  };

const authenticated =
  (session: string, prepare: (api: FakeApi) => void = () => {}) =>
  async (page: Page, api: FakeApi, locale: Locale) => {
    await signedIn(ACCOUNTS.administrator, (fake) => {
      fake.session = session;
      prepare(fake);
    })(page, api, locale);
    await expect(page.getByTestId('session-state')).not.toContainText(
      text(locale, 'state.checking'),
    );
  };

/** A linha de uma conta na gestão. */
export const accountRow = (page: Page, name: string) =>
  page.getByRole('listitem', { name, exact: true });

export async function createAccount(page: Page, locale: Locale, name: string) {
  await page.getByLabel(text(locale, 'accounts.name'), { exact: true }).fill(name);
  await page.getByLabel(text(locale, 'accounts.password'), { exact: true }).fill(PASSWORD);
  await button(page, locale, 'accounts.create').click();
}

async function management(page: Page, api: FakeApi, locale: Locale) {
  await authenticated('disconnected')(page, api, locale);
  await expect(accountRow(page, WIDE_NAME)).toBeVisible();
}

async function pairing(page: Page, api: FakeApi, locale: Locale) {
  await authenticated('disconnected', (fake) => fake.fill())(page, api, locale);
  await button(page, locale, 'session.pair').click();
}

/** Abre a nova senha provisória da conta larga e chega à confirmação. */
export async function askReset(page: Page, locale: Locale) {
  const row = accountRow(page, WIDE_NAME);
  await row.getByRole('button', { name: text(locale, 'accounts.newPassword') }).click();
  await row.locator('input[type=password]').fill(PASSWORD);
  await row.getByRole('button', { name: text(locale, 'accounts.savePassword') }).click();
  await expect(row.getByText(text(locale, 'accounts.confirmReset'))).toBeVisible();
  return row;
}

async function inboxOpen(page: Page, api: FakeApi, locale: Locale, prepare: (fake: FakeApi) => void = () => {}) {
  await authenticated('connected', (fake) => {
    fake.fillInbox();
    prepare(fake);
  })(page, api, locale);
  await expect(page.getByRole('region', { name: text(locale, 'inbox.region'), exact: true })).toBeVisible();
}

const tab = (page: Page, locale: Locale, name: 'conversations' | 'contacts' | 'media' | 'settings') =>
  button(page, locale, `inbox.tab.${name}`);

function INBOX_SCREENS(): Screen[] {
  return [
    {
      name: 'caixa de entrada: aceite',
      async open(page, api, locale) {
        await inboxOpen(page, api, locale, (fake) => {
          fake.inbox.accepted = false;
        });
        await expect(button(page, locale, 'inbox.notice.accept')).toBeVisible();
      },
    },
    {
      name: 'caixa de entrada: lista de conversas',
      async open(page, api, locale) {
        await inboxOpen(page, api, locale);
        await expect(page.getByRole('button', { name: /C{32}/ })).toBeVisible();
      },
    },
    {
      name: 'caixa de entrada: conversa com campo de resposta',
      async open(page, api, locale) {
        await inboxOpen(page, api, locale);
        await page.getByRole('button', { name: /C{32}/ }).click();
        await expect(page.getByLabel(text(locale, 'inbox.compose.label'), { exact: true })).toBeVisible();
      },
    },
    {
      name: 'caixa de entrada: contatos',
      async open(page, api, locale) {
        await inboxOpen(page, api, locale);
        await tab(page, locale, 'contacts').click();
        await expect(page.getByRole('button', { name: /K{32}/ })).toBeVisible();
      },
    },
    {
      name: 'caixa de entrada: mídias',
      async open(page, api, locale) {
        await inboxOpen(page, api, locale);
        await tab(page, locale, 'media').click();
        await expect(page.getByRole('list').last()).toBeVisible();
      },
    },
    {
      name: 'caixa de entrada: ajustes com confirmação',
      async open(page, api, locale) {
        await inboxOpen(page, api, locale, (fake) => {
          fake.inbox.sealedAt = AT;
        });
        await tab(page, locale, 'settings').click();
        await page.getByLabel(text(locale, 'inbox.settings.days'), { exact: true }).fill('5');
        await button(page, locale, 'inbox.settings.save').click();
        await expect(page.getByRole('group', { name: text(locale, 'inbox.settings.confirmRegion') })).toBeVisible();
      },
    },
  ];
}

/** Todas as telas e estados existentes. */
export const SCREENS: Screen[] = [
  {
    name: 'login',
    async open(page) {
      await page.goto('/');
      await expect(page.locator('input[type=password]')).toBeVisible();
    },
  },
  {
    name: 'sem administrador',
    async open(page, api, locale) {
      api.health = { whatsappIntegration: 'available', storage: 'available', administrator: 'missing' };
      await page.goto('/');
      await expect(page.getByRole('status')).toHaveText(text(locale, 'status.administratorMissing'));
    },
  },
  {
    name: 'estado indisponível e login com erro',
    async open(page, api, locale) {
      api.health = { whatsappIntegration: 'unauthenticated', storage: 'unavailable' };
      await page.goto('/');
      await signIn(page, locale, 'errado');
      await expect(page.getByRole('alert')).toBeVisible();
      await expect(page.getByTestId('administrator-status')).toHaveText(
        text(locale, 'status.administrator', { state: text(locale, 'state.unknown') }),
      );
    },
  },
  {
    name: 'acesso não conferido',
    async open(page, api, locale) {
      api.accessFailure = { status: 503, code: 'STORAGE_UNAVAILABLE' };
      await page.goto('/');
      await expect(page.getByRole('alert')).toHaveText(text(locale, 'error.storageUnavailable'));
    },
  },
  {
    name: 'senha provisória',
    open: signedIn(ACCOUNTS.provisional),
  },
  {
    name: 'senha provisória com troca recusada',
    async open(page, api, locale) {
      await signedIn(ACCOUNTS.provisional)(page, api, locale);
      await changePassword(page, locale, 'senha-sintetica-errada');
      await expect(page.getByRole('alert')).toHaveText(
        text(locale, 'error.currentPasswordIncorrect'),
      );
    },
  },
  { name: 'conta comum', open: signedIn(ACCOUNTS.common) },
  ...INBOX_SCREENS(),
  {
    name: 'conta comum com QR code e aviso de privacidade',
    async open(page, api, locale) {
      await signedIn(ACCOUNTS.common, (fake) => fake.fill())(page, api, locale);
      await expect(page.getByRole('region', { name: text(locale, 'privacy.heading') })).toBeVisible();
      await button(page, locale, 'session.pair').click();
      await expect(page.getByRole('img', { name: text(locale, 'session.qrAlt') })).toBeVisible();
    },
  },
  { name: 'gestão de contas', open: management },
  {
    name: 'gestão com conta criada',
    async open(page, api, locale) {
      await management(page, api, locale);
      await createAccount(page, locale, 'M'.repeat(32));
      await expect(page.getByRole('status')).toHaveText(text(locale, 'accounts.created'));
    },
  },
  {
    name: 'gestão com nome em uso',
    async open(page, api, locale) {
      await management(page, api, locale);
      // Nome curto: o campo mantém o que foi digitado, e um campo de texto rola o próprio valor.
      await createAccount(page, locale, ACCOUNTS.provisional.name);
      await expect(page.getByRole('alert')).toHaveText(text(locale, 'error.nameInUse'));
    },
  },
  {
    name: 'gestão com nova senha provisória aberta',
    async open(page, api, locale) {
      await management(page, api, locale);
      const row = accountRow(page, WIDE_NAME);
      await row.getByRole('button', { name: text(locale, 'accounts.newPassword') }).click();
      await expect(row.locator('input[type=password]')).toBeVisible();
    },
  },
  {
    name: 'gestão com confirmação da redefinição',
    async open(page, api, locale) {
      await management(page, api, locale);
      await askReset(page, locale);
    },
  },
  {
    name: 'gestão com nova senha provisória definida',
    async open(page, api, locale) {
      await management(page, api, locale);
      const row = await askReset(page, locale);
      await row.getByRole('button', { name: text(locale, 'accounts.confirm') }).click();
      await expect(row.getByRole('status')).toHaveText(text(locale, 'accounts.passwordSet'));
    },
  },
  {
    name: 'conta comum com senha trocada',
    async open(page, api, locale) {
      await signedIn(ACCOUNTS.common)(page, api, locale);
      await changePassword(page, locale);
      await expect(page.getByRole('status')).toHaveText(text(locale, 'password.changed'));
    },
  },
  {
    name: 'estado desconhecido',
    async open(page, api, locale) {
      api.health = null;
      await page.goto('/');
      await expect(page.getByTestId('storage-status')).toContainText(text(locale, 'state.unknown'));
    },
  },
  { name: 'sessão conectada com avisos', open: authenticated('connected', (api) => api.fill()) },
  { name: 'sessão não conectada, sem avisos', open: authenticated('disconnected') },
  { name: 'integração indisponível', open: authenticated('integration_unavailable') },
  { name: 'estado de sessão desconhecido', open: authenticated('outro') },
  {
    name: 'QR code',
    async open(page, api, locale) {
      await pairing(page, api, locale);
      await expect(page.getByRole('img', { name: text(locale, 'session.qrAlt') })).toBeVisible();
    },
  },
  {
    name: 'orientação sem QR code',
    async open(page, api, locale) {
      api.qr = null;
      await pairing(page, api, locale);
      await expect(page.getByRole('status')).toBeVisible();
    },
  },
  {
    name: 'alerta de pareamento recusado',
    async open(page, api, locale) {
      api.pairingFailure = { status: 503, code: 'INTEGRATION_UNAVAILABLE' };
      await pairing(page, api, locale);
      await expect(page.getByRole('alert')).toBeVisible();
    },
  },
  {
    name: 'alerta de armazenamento indisponível',
    async open(page, api, locale) {
      await authenticated('connected', (fake) => {
        fake.noticesFailure = { status: 503, code: 'STORAGE_UNAVAILABLE' };
      })(page, api, locale);
      await expect(page.getByRole('alert')).toHaveText(text(locale, 'error.storageUnavailable'));
    },
  },
];
