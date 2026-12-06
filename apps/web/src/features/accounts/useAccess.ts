import { useCallback, useRef, useState } from 'react';
import { UnauthorizedError } from '../../shared/api';
import type { MessageKey } from '../../shared/i18n';
import { usePolling } from '../../shared/polling';
import { fetchIdentity, type Identity } from './api';

export type AccessState =
  | { status: 'checking' }
  /** O acesso não pôde ser conferido: não é o mesmo que não ter acesso. */
  | { status: 'unavailable'; failure: unknown }
  | { status: 'anonymous'; notice?: MessageKey }
  | { status: 'signed-in'; identity: Identity; failure?: unknown };

/**
 * Situação do acesso: conferida ao abrir e a cada 5 s enquanto não se sabe que não há acesso (outra
 * aba pode ter trocado a conta). Sem conseguir conferir, o acesso em uso é mantido e a consulta se
 * repete.
 */
export function useAccess() {
  const [state, setState] = useState<AccessState>({ status: 'checking' });
  // Muda a cada entrada, saída ou troca de senha: respostas de antes delas são descartadas.
  const generation = useRef(0);

  const change = useCallback((next: (current: AccessState) => AccessState) => {
    generation.current += 1;
    setState(next);
  }, []);
  const enter = useCallback(
    (identity: Identity) => change(() => ({ status: 'signed-in', identity })),
    [change],
  );
  const leave = useCallback(
    (notice?: MessageKey) => change(() => ({ status: 'anonymous', notice })),
    [change],
  );
  const passwordChanged = useCallback(
    () =>
      change((current) =>
        current.status === 'signed-in'
          ? { ...current, identity: { ...current.identity, passwordChangeRequired: false } }
          : current,
      ),
    [change],
  );

  const check = useCallback(
    async (isCurrent: () => boolean) => {
      const asked = generation.current;
      const stale = () => !isCurrent() || asked !== generation.current;
      try {
        const identity = await fetchIdentity();
        if (!stale()) setState({ status: 'signed-in', identity });
      } catch (failure) {
        if (stale()) return;
        if (failure instanceof UnauthorizedError) leave();
        else {
          setState((current) =>
            current.status === 'signed-in'
              ? { ...current, failure }
              : { status: 'unavailable', failure },
          );
        }
      }
    },
    [leave],
  );

  // `ACCOUNT_CHANGED`: a tela é descartada e o acesso, conferido na hora.
  const recheck = useCallback(() => {
    change(() => ({ status: 'checking' }));
    void check(() => true);
  }, [change, check]);

  usePolling(check, 5000, {
    active: state.status !== 'anonymous',
    immediate: state.status === 'checking',
  });

  return { state, enter, leave, passwordChanged, recheck };
}
