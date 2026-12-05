import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from 'react';
import { type Catalogs, catalogs as builtIn, fill, type MessageKey } from './catalog';
import { formatDate, formatNumber } from './format';
import { type Locale, readPreference, resolveLocale, writePreference } from './locale';
import { PRODUCT_NAME } from './names';

export interface I18n {
  locale: Locale;
  /** Escolha manual: vale na hora e é lembrada neste navegador. */
  setLocale(locale: Locale): void;
  t(key: MessageKey, params?: Record<string, string>): string;
  formatDate(instant: string): string;
  formatNumber(value: number): string;
}

const Context = createContext<I18n | undefined>(undefined);

interface Props {
  children: ReactNode;
  /** Substitui os catálogos, para a verificação com marcadores. */
  catalogs?: Catalogs;
}

export function I18nProvider({ children, catalogs = builtIn }: Props) {
  const [locale, setState] = useState<Locale>(() =>
    resolveLocale(readPreference(), navigator.languages),
  );

  const value = useMemo<I18n>(
    () => ({
      locale,
      setLocale: (next) => {
        writePreference(next);
        setState(next);
      },
      t: (key, params) => fill(catalogs[locale][key], params),
      formatDate: (instant) => formatDate(locale, instant),
      formatNumber: (number) => formatNumber(locale, number),
    }),
    [locale, catalogs],
  );

  useEffect(() => {
    document.documentElement.lang = locale;
    document.title = value.t('page.title', { product: PRODUCT_NAME });
  }, [locale, value]);

  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useI18n(): I18n {
  const value = useContext(Context);
  if (!value) throw new Error('useI18n exige um I18nProvider');
  return value;
}
