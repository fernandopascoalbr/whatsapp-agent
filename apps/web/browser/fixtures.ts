// Backend simulado sobre /api/, com dados sintéticos para todos os estados das telas.
import { test as base, expect, type Page } from '@playwright/test';
import { en } from '../src/shared/i18n/messages/en';
import { es } from '../src/shared/i18n/messages/es';

export { expect };

export type Locale = 'en' | 'es';
export const LOCALES: Locale[] = ['en', 'es'];
export const CATALOGS = { en, es };
export const SECRET = 'segredo-sintetico';
const AT = '2026-01-01T23:59:59.000Z';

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

export interface FakeApi {
  /** `null`: o backend não responde. */
  health: { whatsappIntegration: string; storage: string } | null;
  authenticated: boolean;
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
    health: { whatsappIntegration: 'available', storage: 'available' },
    authenticated: false,
    session: 'disconnected',
    qr: QR,
    pairingFailure: undefined,
    noticesFailure: undefined,
    notices: { total: 0, lastReceivedAt: null, types: {} },
    requests: [],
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
    if (key === 'POST /api/operator/session') {
      if ((request.postDataJSON() as { secret: string }).secret !== SECRET) {
        return refuse(401, 'INVALID_CREDENTIALS');
      }
      api.authenticated = true;
      return empty();
    }
    if (!api.authenticated) return refuse(401, 'UNAUTHORIZED');
    switch (key) {
      case 'GET /api/operator/session':
        return empty();
      case 'DELETE /api/operator/session':
        api.authenticated = false;
        return empty();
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

export async function signIn(page: Page, locale: Locale, secret = SECRET) {
  await page.getByLabel(text(locale, 'operator.secret')).fill(secret);
  await button(page, locale, 'operator.signIn').click();
}

export interface Screen {
  name: string;
  open(page: Page, api: FakeApi, locale: Locale): Promise<void>;
}

const authenticated =
  (session: string, prepare: (api: FakeApi) => void = () => {}) =>
  async (page: Page, api: FakeApi, locale: Locale) => {
    api.authenticated = true;
    api.session = session;
    prepare(api);
    await page.goto('/');
    await expect(button(page, locale, 'operator.signOut')).toBeVisible();
    await expect(page.getByTestId('session-state')).not.toContainText(
      text(locale, 'state.checking'),
    );
  };

async function pairing(page: Page, api: FakeApi, locale: Locale) {
  await authenticated('disconnected', (fake) => fake.fill())(page, api, locale);
  await button(page, locale, 'session.pair').click();
}

/** Todas as telas e estados existentes. */
export const SCREENS: Screen[] = [
  {
    name: 'entrada de operador',
    async open(page) {
      await page.goto('/');
      await expect(page.locator('input[type=password]')).toBeVisible();
    },
  },
  {
    name: 'estado indisponível e entrada com erro',
    async open(page, api, locale) {
      api.health = { whatsappIntegration: 'unauthenticated', storage: 'unavailable' };
      await page.goto('/');
      await signIn(page, locale, 'errado');
      await expect(page.getByRole('alert')).toBeVisible();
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
