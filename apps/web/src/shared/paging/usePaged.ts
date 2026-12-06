import { useCallback, useRef, useState } from 'react';
import { usePolling } from '../polling';

export const REFRESH_MS = 10_000;
export const PAGE_SIZE = 30;

/** Uma página de uma lista paginada por cursor. */
export interface Page<T> {
  items: T[];
  next: string | null;
}

/**
 * Lista paginada por cursor, atualizada a cada 10 s. A primeira página é reconsultada e substitui o
 * começo; as páginas mais antigas, pedidas pela pessoa, ficam como estão. Mudar `scope` recomeça.
 */
export function usePaged<T>(
  load: (before?: string) => Promise<Page<T>>,
  keyOf: (item: T) => string,
  scope: string,
  onFailure: (failure: unknown) => void,
  onSuccess?: () => void,
) {
  const [state, setState] = useState<{ scope: string; head: T[]; older: T[]; next: string | null }>();
  const cursor = useRef<string | null>(null);
  const busy = useRef(false);

  usePolling(async (isCurrent) => {
    try {
      const page = await load();
      if (!isCurrent()) return;
      onSuccess?.();
      setState((previous) => {
        const older = previous?.scope === scope ? previous.older : [];
        const own = previous?.scope === scope && older.length > 0 ? previous.next : page.next;
        cursor.current = own;
        const known = new Set(page.items.map(keyOf));
        return {
          scope,
          head: page.items,
          older: older.filter((item) => !known.has(keyOf(item))),
          next: own,
        };
      });
    } catch (failure) {
      if (isCurrent()) onFailure(failure);
    }
  }, REFRESH_MS);

  const more = useCallback(async () => {
    const before = cursor.current;
    if (!before || busy.current) return;
    busy.current = true;
    try {
      const page = await load(before);
      setState((previous) => {
        if (!previous || previous.scope !== scope) return previous;
        cursor.current = page.next;
        const known = new Set([...previous.head, ...previous.older].map(keyOf));
        return {
          ...previous,
          older: [...previous.older, ...page.items.filter((item) => !known.has(keyOf(item)))],
          next: page.next,
        };
      });
    } catch (failure) {
      onFailure(failure);
    } finally {
      busy.current = false;
    }
  }, [load, keyOf, scope, onFailure]);

  const current = state?.scope === scope ? state : undefined;
  return {
    items: current ? [...current.head, ...current.older] : undefined,
    hasMore: current?.next != null,
    more,
  };
}
