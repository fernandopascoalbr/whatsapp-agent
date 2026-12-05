/** Somente estes idiomas (FR-005). */
export const LOCALES = ['en', 'es'] as const;
export type Locale = (typeof LOCALES)[number];

const STORAGE_KEY = 'whatsapp-agent.locale';

const isLocale = (value: unknown): value is Locale =>
  (LOCALES as readonly unknown[]).includes(value);

/**
 * Preferência guardada válida; senão a primeira entrada do navegador cuja subetiqueta primária seja
 * um idioma suportado; senão inglês (data-model).
 */
export function resolveLocale(stored: string | null, languages: readonly string[]): Locale {
  if (isLocale(stored)) return stored;
  for (const language of languages) {
    const primary = language.split('-')[0]?.toLowerCase();
    if (isLocale(primary)) return primary;
  }
  return 'en';
}

// O navegador pode recusar o armazenamento: a preferência então vale só enquanto a página durar.
export function readPreference(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function writePreference(locale: Locale): void {
  try {
    localStorage.setItem(STORAGE_KEY, locale);
  } catch {
    // A troca continua valendo em memória.
  }
}
