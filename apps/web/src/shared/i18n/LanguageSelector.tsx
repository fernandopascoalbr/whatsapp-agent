import { useI18n } from './I18nProvider';
import { LOCALES } from './locale';
import { LANGUAGE_NAMES } from './names';

/** Sempre visível na moldura: um clique troca, sem recarregar nem perder o que está em andamento. */
export function LanguageSelector() {
  const { locale, setLocale, t } = useI18n();
  return (
    <div role="group" aria-label={t('language.group')}>
      {LOCALES.map((option) => (
        <button
          key={option}
          type="button"
          lang={option}
          aria-pressed={option === locale}
          onClick={() => setLocale(option)}
        >
          {LANGUAGE_NAMES[option]}
        </button>
      ))}
    </div>
  );
}
