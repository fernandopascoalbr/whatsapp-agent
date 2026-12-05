import { useCallback, useState } from 'react';
import { RequestError, UnauthorizedError } from '../api';

/**
 * Alertas por origem, em ordem de exibição. O de uma ação do operador (`pair`, `action`) fica até a
 * próxima ação; o de uma consulta periódica (`session`, `renewal`, `notices`) sai quando ela volta a
 * ter sucesso.
 */
const SOURCES = ['pair', 'action', 'session', 'renewal', 'notices'] as const;
export type Source = (typeof SOURCES)[number];

function describeFailure(error: unknown): string {
  if (error instanceof RequestError && error.status === 409) return 'Já há um número conectado.';
  if (error instanceof RequestError && error.status === 503) {
    return 'Integração de WhatsApp indisponível.';
  }
  return 'Não foi possível concluir a operação.';
}

export interface Alerts {
  /** O único alerta visível. */
  current: string | undefined;
  /** Registra a falha de uma origem; sem acesso de operador, avisa quem chamou. */
  handle(source: Source, failure: unknown): void;
  clear(...sources: Source[]): void;
}

export function useAlerts(onUnauthorized: () => void): Alerts {
  const [alerts, setAlerts] = useState<Partial<Record<Source, string>>>({});

  const handle = useCallback(
    (source: Source, failure: unknown) => {
      if (failure instanceof UnauthorizedError) onUnauthorized();
      else setAlerts((current) => ({ ...current, [source]: describeFailure(failure) }));
    },
    [onUnauthorized],
  );

  const clear = useCallback((...sources: Source[]) => {
    setAlerts((current) => {
      const next = { ...current };
      for (const source of sources) delete next[source];
      return next;
    });
  }, []);

  return { current: SOURCES.map((source) => alerts[source]).find(Boolean), handle, clear };
}
