// Teclado, toque, idioma, contraste renderizado, origem dos recursos e tokens (contracts/ui.md).
import type { Page } from '@playwright/test';
import {
  ACCOUNTS,
  accountRow,
  askReset,
  button,
  expect,
  LOCALES,
  type Locale,
  SCREENS,
  PASSWORD,
  signIn,
  test,
  text,
  WIDE_NAME,
} from './fixtures';

const browserLocale = (locale: Locale) => (locale === 'es' ? 'es-ES' : 'en-US');
const other = (locale: Locale): Locale => (locale === 'en' ? 'es' : 'en');
const INBOX_TABS = ['conversations', 'contacts', 'media', 'settings'] as const;
const NAMES = { en: 'English', es: 'Español' };

/** O controle com foco: nome acessível e se o foco aparece. */
const focused = (page: Page) =>
  page.evaluate(() => {
    const element = document.activeElement as HTMLInputElement | null;
    if (!element || element === document.body) return null;
    const style = getComputedStyle(element);
    return {
      name:
        element.getAttribute('aria-label') ??
        element.labels?.[0]?.textContent ??
        element.textContent ??
        '',
      visible: style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) >= 2,
    };
  });

/** Percorre com Tab e devolve os nomes, exigindo foco visível em cada um. */
async function tabThrough(page: Page, count: number) {
  // Um clique no título leva o ponto de partida do teclado para o começo da página.
  await page.getByRole('heading', { level: 1 }).click();
  const names: string[] = [];
  for (let step = 0; step < count; step += 1) {
    await page.keyboard.press('Tab');
    const current = await focused(page);
    expect(current, `passo ${step + 1}`).not.toBeNull();
    expect(current?.visible, `foco visível em ${current?.name}`).toBe(true);
    expect(current?.name.trim(), `nome no passo ${step + 1}`).not.toBe('');
    names.push(current?.name.trim() ?? '');
  }
  return names;
}

/** Controles do cartão do agente (aviso, abas e configuração): o começo é fixo, o resto só precisa de nome. */
const AGENT_STOPS = 39;
function expectAgentSegment(segment: string[], locale: Locale) {
  expect(segment).toHaveLength(AGENT_STOPS);
  expect(segment.slice(0, 5)).toEqual([
    text(locale, 'agent.notice.accept'),
    ...(['settings', 'providers', 'drafts', 'runs'] as const).map((name) => text(locale, `agent.tab.${name}`)),
  ]);
}

for (const locale of LOCALES) {
  test.describe(`teclado (${locale})`, () => {
    test.use({ locale: browserLocale(locale) });

    const field = (page: Page, key: Parameters<typeof text>[1], language: Locale = locale) =>
      page.getByLabel(text(language, key), { exact: true });
    const passwordForm = (['current', 'new', 'confirm'] as const)
      .map((name) => text(locale, `password.${name}`))
      .concat(text(locale, 'password.submit'));

    test('administrador: alcança e aciona tudo em ordem, com foco visível e nome no idioma', async ({
      page,
      api,
    }) => {
      api.fill();
      await page.goto('/');
      await expect(page.locator('input[type=password]')).toBeVisible();
      expect(await tabThrough(page, 5)).toEqual([
        NAMES.en,
        NAMES.es,
        text(locale, 'signIn.name'),
        text(locale, 'signIn.password'),
        text(locale, 'signIn.submit'),
      ]);
      await field(page, 'signIn.name').focus();
      await page.keyboard.type(ACCOUNTS.administrator.name);
      await page.keyboard.press('Tab');
      await page.keyboard.type(PASSWORD);
      await page.keyboard.press('Enter');
      await expect(button(page, locale, 'account.signOut')).toBeVisible();
      await expect(button(page, locale, 'session.pair')).toBeEnabled();
      await expect(accountRow(page, WIDE_NAME)).toBeVisible();
      // Três contas comuns, cada uma com duas ações; a do administrador não tem nenhuma.
      const commonRows = [0, 1, 2].flatMap((row) => [
        text(locale, row === 2 ? 'accounts.reactivate' : 'accounts.deactivate'),
        text(locale, 'accounts.newPassword'),
      ]);
      const stops = await tabThrough(page, 18 + AGENT_STOPS + 4);
      const before = stops.slice(0, 18);
      expectAgentSegment(stops.slice(18, 18 + AGENT_STOPS), locale);
      expect(stops.slice(-4)).toEqual(passwordForm);
      expect(before).toEqual([
        NAMES.en,
        NAMES.es,
        text(locale, 'account.signOut'),
        text(locale, 'session.pair'),
        text(locale, 'session.disconnect'),
        ...INBOX_TABS.map((name) => text(locale, `inbox.tab.${name}`)),
        text(locale, 'accounts.name'),
        text(locale, 'accounts.password'),
        text(locale, 'accounts.create'),
        ...commonRows,
      ]);
      await button(page, locale, 'session.pair').focus();
      await page.keyboard.press('Space');
      await expect(page.getByRole('img', { name: text(locale, 'session.qrAlt') })).toBeVisible();
      await button(page, locale, 'session.disconnect').focus();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('img')).toHaveCount(0);
      await page.getByRole('button', { name: NAMES[other(locale)] }).focus();
      await page.keyboard.press('Enter');
      await button(page, other(locale), 'account.signOut').focus();
      await page.keyboard.press('Enter');
      await expect(field(page, 'signIn.name', other(locale))).toBeVisible();
    });

    test('gestão de contas só com o teclado: criar, desativar, reativar e nova senha', async ({
      page,
      api,
    }) => {
      api.account = { ...ACCOUNTS.administrator };
      await page.goto('/');
      await field(page, 'accounts.name').focus();
      await page.keyboard.type('conta.criada');
      await page.keyboard.press('Tab');
      await page.keyboard.type(PASSWORD);
      await page.keyboard.press('Enter');
      await expect(page.getByRole('status')).toHaveText(text(locale, 'accounts.created'));
      await expect(field(page, 'accounts.password')).toHaveValue('');

      const row = accountRow(page, 'conta.criada');
      const action = (key: Parameters<typeof text>[1]) =>
        row.getByRole('button', { name: text(locale, key), exact: true });
      await action('accounts.deactivate').focus();
      await page.keyboard.press('Space');
      await expect(action('accounts.reactivate')).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(action('accounts.deactivate')).toBeFocused();

      await action('accounts.newPassword').focus();
      await page.keyboard.press('Enter');
      await expect(action('accounts.newPassword')).toHaveAttribute('aria-expanded', 'true');
      await page.keyboard.press('Tab');
      await page.keyboard.type(PASSWORD);
      await page.keyboard.press('Enter');
      // A redefinição desconecta o WhatsApp da conta: o foco vai a Cancelar, e só a confirmação age.
      await expect(row.getByText(text(locale, 'accounts.confirmReset'))).toBeVisible();
      await expect(action('accounts.cancel')).toBeFocused();
      await page.keyboard.press('Shift+Tab');
      await expect(action('accounts.confirm')).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(row.getByRole('status')).toHaveText(text(locale, 'accounts.passwordSet'));
      await expect(action('accounts.newPassword')).toBeFocused();
      await expect(row.locator('input')).toHaveCount(0);
      expect(api.requests.every((url) => !url.includes('conta.criada'))).toBe(true);
    });

    test('senha provisória: troca só com o teclado e chega à área da conta', async ({ page, api }) => {
      api.account = { ...ACCOUNTS.provisional };
      await page.goto('/');
      await expect(button(page, locale, 'account.signOut')).toBeVisible();
      expect(await tabThrough(page, 7)).toEqual([
        NAMES.en,
        NAMES.es,
        text(locale, 'account.signOut'),
        ...passwordForm,
      ]);
      await field(page, 'password.current').focus();
      for (const value of [PASSWORD, 'senha-sintetica-nova', 'senha-sintetica-nova']) {
        await page.keyboard.type(value);
        await page.keyboard.press('Tab');
      }
      await page.keyboard.press('Enter');
      await expect(page.getByRole('status')).toHaveText(text(locale, 'password.changed'));
      await expect(page.getByTestId('session-state')).toBeVisible();
    });

    test('conta comum: área de WhatsApp com teclado, sem gestão e sem pedidos a ela', async ({
      page,
      api,
    }) => {
      await page.goto('/');
      await signIn(page, locale, ACCOUNTS.common.name);
      await expect(page.getByTestId('session-state')).toBeVisible();
      const stops = await tabThrough(page, 9 + AGENT_STOPS + 4);
      expect(stops.slice(0, 9)).toEqual([
        NAMES.en,
        NAMES.es,
        text(locale, 'account.signOut'),
        text(locale, 'session.pair'),
        text(locale, 'session.disconnect'),
        ...INBOX_TABS.map((name) => text(locale, `inbox.tab.${name}`)),
      ]);
      expectAgentSegment(stops.slice(9, 9 + AGENT_STOPS), locale);
      expect(stops.slice(-4)).toEqual(passwordForm);
      await button(page, locale, 'session.pair').focus();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('img', { name: text(locale, 'session.qrAlt') })).toBeVisible();
      expect(api.requests.filter((url) => /\/api\/accounts/.test(url))).toEqual([]);
    });

    test('confirmação da redefinição: cancelar não envia nada', async ({
      page,
      api,
    }) => {
      api.account = { ...ACCOUNTS.administrator };
      await page.goto('/');
      const row = await askReset(page, locale);
      await row.getByRole('button', { name: text(locale, 'accounts.cancel') }).click();
      await expect(row.getByText(text(locale, 'accounts.confirmReset'))).toHaveCount(0);
      expect(api.requests.some((url) => url.endsWith('/api/accounts/password'))).toBe(false);
    });

    test('caixa de entrada só com o teclado: responder e reduzir a retenção com confirmação', async ({
      page,
      api,
    }) => {
      api.account = { ...ACCOUNTS.administrator };
      api.session = 'connected';
      api.fillInbox();
      await page.goto('/');
      await page.getByRole('button', { name: /C{32}/ }).focus();
      await page.keyboard.press('Enter');
      const reply = page.getByLabel(text(locale, 'inbox.compose.label'), { exact: true });
      await reply.focus();
      await page.keyboard.type('1234');
      await page.keyboard.press('Tab');
      expect((await focused(page))?.visible).toBe(true);
      await page.keyboard.press('Enter');
      await expect.poll(() => api.inbox.sent.length).toBe(1);
      expect(api.inbox.sent[0]?.key).toMatch(/^[0-9a-f-]{36}$/);

      await button(page, locale, 'inbox.tab.settings').focus();
      await page.keyboard.press('Enter');
      const days = page.getByLabel(text(locale, 'inbox.settings.days'), { exact: true });
      await days.fill('5');
      await page.keyboard.press('Enter');
      const cancel = button(page, locale, 'inbox.settings.cancel');
      await expect(cancel).toBeFocused();
      await page.keyboard.press('Enter');
      expect(api.inbox.retentionPuts).toEqual([]);
      await days.fill('5');
      await page.keyboard.press('Enter');
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Enter');
      await expect.poll(() => api.inbox.retentionPuts).toEqual([{ days: 5, confirm: true }]);
    });

    test('alertas e orientação são anunciados', async ({ page, api }) => {
      await page.goto('/');
      await signIn(page, locale, ACCOUNTS.administrator.name, 'errada');
      await expect(page.getByRole('alert')).toHaveText(text(locale, 'error.accessDenied'));
      api.qr = null;
      await signIn(page, locale);
      await button(page, locale, 'session.pair').click();
      await expect(page.getByRole('status')).toHaveText(text(locale, 'session.noQr'));
    });
  });

  test.describe(`troca de idioma (a partir de ${locale})`, () => {
    test.use({ locale: browserLocale(locale), viewport: { width: 320, height: 700 } });
    const next = other(locale);

    test('um clique, em até 1 s, sem recarregar, preservando o campo digitado', async ({ page, api }) => {
      api.account = undefined;
      await page.goto('/');
      await page.getByLabel(text(locale, 'signIn.name')).fill('digitado');
      await page.evaluate(() => Object.assign(window, { marca: 'mesma página' }));
      await page.getByRole('button', { name: NAMES[next] }).click();
      await expect(page.getByLabel(text(next, 'signIn.name'))).toHaveValue('digitado', {
        timeout: 1000,
      });
      await expect(page.locator('html')).toHaveAttribute('lang', next);
      expect(await page.evaluate(() => (window as unknown as { marca?: string }).marca)).toBe(
        'mesma página',
      );
    });

    test('preserva o acesso e o QR code, e a escolha é lembrada', async ({ page, api }) => {
      await page.goto('/');
      await signIn(page, locale);
      await button(page, locale, 'session.pair').click();
      const qr = (language: Locale) => page.getByRole('img', { name: text(language, 'session.qrAlt') });
      const source = await qr(locale).getAttribute('src');
      const before = api.logins;
      await page.getByRole('button', { name: NAMES[next] }).click();
      await expect(qr(next)).toHaveAttribute('src', source ?? '', { timeout: 1000 });
      await expect(button(page, next, 'account.signOut')).toBeVisible();
      expect(api.logins).toBe(before);

      await page.reload();
      await expect(page.locator('html')).toHaveAttribute('lang', next);
      await expect(button(page, next, 'account.signOut')).toBeVisible();
    });
  });
}

/** Textos visíveis cujo contraste renderizado fica abaixo de 4,5 para 1. */
const lowContrast = (page: Page) =>
  page.evaluate(() => {
    const parse = (color: string) => (color.match(/[\d.]+/g) ?? []).map(Number);
    const luminance = (rgb: number[]) => {
      const [r, g, b] = rgb.slice(0, 3).map((value) => {
        const channel = value / 255;
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      }) as [number, number, number];
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const background = (element: Element | null): number[] => {
      for (; element; element = element.parentElement) {
        const color = parse(getComputedStyle(element).backgroundColor);
        if (color.length === 3 || color[3] === 1) return color;
      }
      return [255, 255, 255];
    };
    const found: string[] = [];
    let checked = 0;
    for (const element of document.body.querySelectorAll<HTMLElement>('*')) {
      const own = [...element.childNodes].some(
        (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
      );
      // Controles desativados estão fora da exigência de contraste.
      if (!own || element.closest(':disabled')) continue;
      const style = getComputedStyle(element);
      if (!style.color.startsWith('rgb')) found.push(`cor em formato inesperado: ${style.color}`);
      const [light, dark] = [luminance(parse(style.color)), luminance(background(element))].sort(
        (a, b) => b - a,
      ) as [number, number];
      const ratio = (light + 0.05) / (dark + 0.05);
      checked += 1;
      if (ratio < 4.5) found.push(`${ratio.toFixed(2)}: ${element.textContent?.slice(0, 40)}`);
    }
    if (checked === 0) found.push('nenhum texto conferido');
    return found;
  });

test.describe('em todas as telas', () => {
  test.use({ locale: 'es-ES', viewport: { width: 360, height: 800 } });

  for (const screen of SCREENS) {
    test(`${screen.name}: contraste, mesma origem e nomes`, async ({ page, api, baseURL }) => {
      await screen.open(page, api, 'es');
      await page.evaluate(() => document.fonts.ready);
      expect(await lowContrast(page)).toEqual([]);
      const outside = api.requests.filter(
        (url) => !url.startsWith(`${baseURL}/`) && !url.startsWith('data:'),
      );
      expect(outside).toEqual([]);
      for (const control of await page.locator('button, input').all()) {
        await expect(control).toHaveAccessibleName(/\p{L}/u);
        expect((await control.boundingBox())?.height).toBeGreaterThanOrEqual(44);
      }
    });
  }
});

test.describe('tokens', () => {
  test.use({ locale: 'en-US' });

  /** Valor que não existe no tema, para provar de onde a cor vem. */
  const NEW = { css: '#ff00ff', rendered: 'rgb(255, 0, 255)' };

  for (const [token, selector, property] of [
    ['primary', 'form button[type=submit]', 'background-color'],
    ['card', 'main section', 'background-color'],
    ['background', 'body', 'background-color'],
    ['foreground', 'body', 'color'],
    ['border', 'main section', 'border-top-color'],
    ['destructive', '[role=alert]', 'background-color'],
    ['secondary', 'header button[aria-pressed=false]', 'background-color'],
  ]) {
    test(`mudar ${token} muda os elementos do papel em todas as telas`, async ({ page, api }) => {
      api.health = { whatsappIntegration: 'available', storage: 'available' };
      await page.goto('/');
      await signIn(page, 'en', 'errado');
      await expect(page.getByRole('alert')).toBeVisible();
      const elements = page.locator(selector as string);
      const values = () =>
        elements.evaluateAll(
          (nodes, name) => nodes.map((node) => getComputedStyle(node).getPropertyValue(name)),
          property as string,
        );
      const before = await values();
      expect(before.length).toBeGreaterThan(0);
      await page.addStyleTag({ content: `:root { --color-${token}: ${NEW.css} !important; }` });
      expect(before).not.toContain(NEW.rendered);
      expect(await values()).toEqual(before.map(() => NEW.rendered));
    });
  }
});
