import { useCallback, useState } from 'react';
import { RequestError, UnauthorizedError } from '../api';
import type { MessageKey } from '../i18n';

/**
 * Alertas por origem, em ordem de exibição. O de uma ação do operador (`pair`, `action`) fica até a
 * próxima ação; o de uma consulta periódica (`session`, `renewal`, `notices`) sai quando ela volta a
 * ter sucesso.
 */
const SOURCES = ['pair', 'action', 'session', 'renewal', 'notices'] as const;
export type Source = (typeof SOURCES)[number];

/** Códigos do backend que têm mensagem própria; os demais são falha genérica. */
const BY_CODE: Record<string, MessageKey> = {
  SESSION_ALREADY_CONNECTED: 'error.sessionAlreadyConnected',
  INTEGRATION_UNAVAILABLE: 'error.integrationUnavailable',
  STORAGE_UNAVAILABLE: 'error.storageUnavailable',
};

function describeFailure(error: unknown): MessageKey {
  const code = error instanceof RequestError ? (error.code ?? '') : '';
  return (Object.hasOwn(BY_CODE, code) && BY_CODE[code]) || 'error.generic';
}

export interface Alerts {
  /** A mensagem do único alerta visível: guarda-se a chave, nunca o texto traduzido. */
  current: MessageKey | undefined;
  /** Registra a falha de uma origem; sem acesso de operador, avisa quem chamou. */
  handle(source: Source, failure: unknown): void;
  clear(...sources: Source[]): void;
}

export function useAlerts(onUnauthorized: () => void): Alerts {
  const [alerts, setAlerts] = useState<Partial<Record<Source, MessageKey>>>({});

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
