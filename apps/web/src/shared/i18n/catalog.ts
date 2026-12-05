import type { Locale } from './locale';
import { en } from './messages/en';
import { es } from './messages/es';

export type MessageKey = keyof typeof en;
export type Catalogs = Record<Locale, Record<MessageKey, string>>;

export const catalogs: Catalogs = { en, es };

/** Substitui os parâmetros `{nome}` da mensagem. */
export const fill = (message: string, params: Record<string, string> = {}): string =>
  message.replace(/\{(\w+)\}/g, (match, name: string) => params[name] ?? match);
