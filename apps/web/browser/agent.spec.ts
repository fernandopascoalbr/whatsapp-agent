// Agente de IA no navegador real (spec 006): token, aceite, ligar, rascunho, marca manual, idiomas.
import { ACCOUNTS, button, expect, LOCALES, test, text } from './fixtures';

const TOKEN = 'SENTINELA-token-do-provedor-0123456789';
const AT = '2026-01-01T12:00:00.000Z';

for (const locale of LOCALES) {
  test.describe(`agente (${locale})`, () => {
    test.use({ locale: locale === 'es' ? 'es-ES' : 'en-US' });

    test('token, aceite, ligar, editar e aprovar rascunho, marcar manual', async ({ page, api }) => {
      api.account = { ...ACCOUNTS.administrator };
      api.session = 'connected';
      api.fillInbox();
      await page.goto('/');

      // Token: digitado, enviado e nunca devolvido.
      await button(page, locale, 'agent.tab.providers').click();
      const field = page.getByLabel(text(locale, 'agent.providers.token', { provider: 'Anthropic' }), { exact: true });
      await field.fill(TOKEN);
      await page
        .getByRole('button', { name: text(locale, 'agent.providers.save', { provider: 'Anthropic' }), exact: true })
        .click();
      await expect.poll(() => api.agent.tokens.get('anthropic')).toBe(TOKEN);
      await expect(field).toHaveValue('');

      // Aceite e ligar.
      await button(page, locale, 'agent.notice.accept').click();
      await expect.poll(() => api.agent.overview.accepted).toBe(true);
      await button(page, locale, 'agent.tab.settings').click();
      await page.getByRole('combobox', { name: text(locale, 'agent.settings.provider') }).selectOption('anthropic');
      await page.getByLabel(text(locale, 'agent.settings.enabled'), { exact: true }).check();
      await button(page, locale, 'agent.settings.save').click();
      await expect.poll(() => api.agent.overview.enabled).toBe(true);

      // Rascunho: editar e aprovar.
      api.agent.drafts = [{ id: 'd1', conversationId: 'c1', text: 'rascunho 1', createdAt: AT, expiresAt: AT }];
      await button(page, locale, 'agent.tab.drafts').click();
      const box = page.getByLabel(text(locale, 'agent.drafts.text'));
      await expect(box).toHaveValue('rascunho 1');
      await box.fill('texto editado 2');
      await button(page, locale, 'agent.drafts.approve').click();
      await expect.poll(() => api.agent.approved).toEqual([{ id: 'd1', text: 'texto editado 2' }]);
      await expect(page.getByText(text(locale, 'agent.drafts.approved'))).toBeVisible();

      // Marcar contato como manual.
      await button(page, locale, 'inbox.tab.contacts').click();
      await page.getByRole('button', { name: text(locale, 'inbox.manual.mark') + ': ' + 'K'.repeat(32) }).click();
      await expect(page.getByText(text(locale, 'inbox.manual'), { exact: true })).toBeVisible();
      expect((api.inbox.contacts[0] as { manual: boolean }).manual).toBe(true);

      // Nenhum token em armazenamento local, URL ou DOM.
      const leaks = await page.evaluate((secret) => {
        const stores = [localStorage, sessionStorage].flatMap((store) =>
          Object.keys(store).map((key) => `${key}=${store.getItem(key)}`),
        );
        return [...stores, location.href, document.documentElement.innerHTML].filter((text) => text.includes(secret));
      }, TOKEN);
      expect(leaks).toEqual([]);
      expect(api.requests.filter((url) => url.includes(TOKEN))).toEqual([]);
    });
  });
}
