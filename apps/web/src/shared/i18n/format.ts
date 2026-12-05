import type { Locale } from './locale';

/** Data e hora no fuso do navegador e nas convenções do idioma ativo (FR-009). */
export const formatDate = (locale: Locale, instant: string): string =>
  new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'medium' }).format(
    new Date(instant),
  );

export const formatNumber = (locale: Locale, value: number): string =>
  new Intl.NumberFormat(locale).format(value);
