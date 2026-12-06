import { ApiException } from './safe-exception.filter.js';

/** Formas das páginas do armazenamento (`storage/inbox.ts`); a camada compartilhada não importa o armazenamento. */
interface Cursor {
  at: Date;
  id: string;
}
interface Page {
  limit: number;
  before?: Cursor;
}
interface Paged<T> {
  items: T[];
  next: Cursor | null;
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;
export const bad = () => new ApiException(400, 'BAD_REQUEST');
export const absent = () => new ApiException(404, 'NOT_FOUND');
export const iso = (date: Date) => date.toISOString();

/** Cursor opaco: horário e identificador da última linha vista. */
export const encode = (cursor: Cursor | null): string | null =>
  cursor ? Buffer.from(`${iso(cursor.at)}|${cursor.id}`).toString('base64url') : null;

export function decode(text: string): Cursor {
  const [at, id, ...extra] = Buffer.from(text, 'base64url').toString().split('|');
  const date = new Date(at ?? '');
  if (extra.length > 0 || !id || !UUID.test(id) || Number.isNaN(date.getTime())) throw bad();
  return { at: date, id };
}

export function pageOf(query: object): Page {
  const { limit, before } = query as { limit?: unknown; before?: unknown };
  if (limit !== undefined && (typeof limit !== 'string' || !/^[0-9]{1,4}$/.test(limit))) throw bad();
  if (before !== undefined && typeof before !== 'string') throw bad();
  const size = limit === undefined ? DEFAULT_LIMIT : Number(limit);
  if (size < 1) throw bad();
  return { limit: Math.min(size, MAX_LIMIT), ...(before === undefined ? {} : { before: decode(before) }) };
}

export const listed = <T, U>(result: Paged<T>, item: (row: T) => U) => ({
  items: result.items.map(item),
  next: encode(result.next),
});

