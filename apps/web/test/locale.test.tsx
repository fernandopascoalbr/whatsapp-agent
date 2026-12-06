import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, resolveLocale, useI18n } from '../src/shared/i18n';
import { en } from '../src/shared/i18n/messages/en';
import { es } from '../src/shared/i18n/messages/es';

const KEY = 'whatsapp-agent.locale';

describe('resolução do idioma (data-model)', () => {
  for (const [languages, expected] of [
    [['es'], 'es'],
    [['es-AR', 'en'], 'es'],
    [['ES-419'], 'es'],
    [['en-GB', 'es'], 'en'],
    [['pt-BR', 'es', 'en'], 'es'],
    [['pt-BR', 'fr', 'en-US'], 'en'],
    [['pt-BR', 'fr'], 'en'],
    [['eu', 'est'], 'en'],
    [[], 'en'],
  ] as const) {
    it(`sem preferência guardada, [${languages.join(', ')}] → ${expected}`, () => {
      expect(resolveLocale(null, languages)).toBe(expected);
    });
  }

  it('a preferência guardada válida prevalece sobre o navegador', () => {
    expect(resolveLocale('en', ['es-ES'])).toBe('en');
    expect(resolveLocale('es', ['en-US'])).toBe('es');
  });

  for (const stored of ['pt', 'EN', 'es-ES', '', '{"locale":"es"}', '__proto__']) {
    it(`preferência guardada desconhecida (${stored || 'vazia'}) é ignorada`, () => {
      expect(resolveLocale(stored, ['es'])).toBe('es');
      expect(resolveLocale(stored, ['fr'])).toBe('en');
    });
  }
});

function Probe() {
  const { locale, setLocale, t } = useI18n();
  return (
    <>
      <p data-testid="locale">{locale}</p>
      <p data-testid="message">{t('status.heading')}</p>
      <button type="button" onClick={() => setLocale(locale === 'en' ? 'es' : 'en')}>
        troca
      </button>
    </>
  );
}

describe('provedor de idioma', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.lang = '';
    document.title = '';
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  const prefer = (...languages: string[]) =>
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(languages);

  const show = () =>
    render(
      <I18nProvider>
        <Probe />
      </I18nProvider>,
    );

  const current = () => screen.getByTestId('locale').textContent;
  const message = () => screen.getByTestId('message').textContent;
  const toggle = () => act(() => void fireEvent.click(screen.getByRole('button')));

  function expectPage(locale: 'en' | 'es') {
    const catalog = locale === 'en' ? en : es;
    expect(current()).toBe(locale);
    expect(message()).toBe(catalog['status.heading']);
    expect(document.documentElement.lang).toBe(locale);
    expect(document.title).toBe(catalog['page.title'].replace('{product}', 'WhatsApp Agent'));
  }

  it('navegador preferindo uma variante de espanhol: tudo em espanhol', () => {
    prefer('es-AR', 'en');
    show();
    expectPage('es');
  });

  it('navegador sem inglês nem espanhol: inglês', () => {
    prefer('pt-BR', 'fr');
    show();
    expectPage('en');
  });

  it('a preferência guardada prevalece sobre o navegador', () => {
    localStorage.setItem(KEY, 'en');
    prefer('es-ES');
    show();
    expectPage('en');
  });

  it('abrir a página não grava preferência: só a escolha manual', () => {
    prefer('es');
    show();
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('a troca vale na hora, é lembrada e a página acompanha', () => {
    prefer('en');
    show();
    toggle();
    expectPage('es');
    expect(localStorage.getItem(KEY)).toBe('es');
    cleanup();
    show();
    expectPage('es');
  });

  it('armazenamento do navegador que lança: funciona e a troca vale em memória', () => {
    prefer('es');
    for (const method of ['getItem', 'setItem'] as const) {
      vi.spyOn(localStorage, method).mockImplementation(() => {
        throw new Error('bloqueado');
      });
    }
    show();
    expectPage('es');
    toggle();
    expectPage('en');
    toggle();
    expectPage('es');
  });
});
