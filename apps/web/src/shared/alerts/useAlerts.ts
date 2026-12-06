import { useCallback, useEffect, useRef, useState } from 'react';
import { AccountChangedError, RequestError, UnauthorizedError } from '../api';
import type { MessageKey } from '../i18n';

/**
 * Alertas por origem, em ordem de exibição. O de uma ação da pessoa (`pair`, `action`) fica até a
 * próxima ação; o de uma consulta periódica (`access`, `session`, `renewal`, `notices`, `inbox`) sai quando
 * ela volta a ter sucesso.
 */
const SOURCES = ['pair', 'action', 'access', 'session', 'renewal', 'notices', 'inbox', 'agent', 'accounts'] as const;
export type Source = (typeof SOURCES)[number];

/** Códigos do backend que têm mensagem própria; os demais são falha genérica. */
const BY_CODE: Record<string, MessageKey> = {
  SESSION_ALREADY_CONNECTED: 'error.sessionAlreadyConnected',
  INTEGRATION_UNAVAILABLE: 'error.integrationUnavailable',
  STORAGE_UNAVAILABLE: 'error.storageUnavailable',
  INVALID_CREDENTIALS: 'error.accessDenied',
  TRY_LATER: 'error.tryLater',
  CURRENT_PASSWORD_INCORRECT: 'error.currentPasswordIncorrect',
  PASSWORD_LENGTH: 'error.passwordLength',
  PASSWORD_EQUALS_NAME: 'error.passwordEqualsName',
  PASSWORD_UNCHANGED: 'error.passwordUnchanged',
  NAME_INVALID: 'error.nameInvalid',
  NAME_IN_USE: 'error.nameInUse',
  ACCEPT_VERSION_OUTDATED: 'error.acceptVersionOutdated',
  CONFIRMATION_REQUIRED: 'error.confirmationRequired',
  CONVERSATION_READ_ONLY: 'error.conversationReadOnly',
  SESSION_NOT_CONNECTED: 'error.sessionNotConnected',
  SEND_KEY_REUSED: 'error.sendKeyReused',
  SEND_RATE_LIMIT: 'error.sendRateLimit',
  AI_TOKEN_REJECTED: 'error.aiTokenRejected',
  AI_PROVIDER_UNAVAILABLE: 'error.aiProviderUnavailable',
  AI_KEY_MISSING: 'error.aiKeyMissing',
  AGENT_NOT_READY: 'error.agentNotReady',
  DRAFT_NOT_AVAILABLE: 'error.draftNotAvailable',
};

/** A mensagem de uma falha: a do código do backend ou a genérica. */
export function describeFailure(error: unknown): MessageKey {
  const code = error instanceof RequestError ? (error.code ?? '') : '';
  return (Object.hasOwn(BY_CODE, code) && BY_CODE[code]) || 'error.generic';
}

export interface Alerts {
  /** A mensagem do único alerta visível: guarda-se a chave, nunca o texto traduzido. */
  current: MessageKey | undefined;
  /** Registra a falha de uma origem; sem acesso válido, ou com outra conta, avisa quem chamou. */
  handle(source: Source, failure: unknown): void;
  clear(...sources: Source[]): void;
}

export function useAlerts(onUnauthorized: () => void, onAccountChanged: () => void): Alerts {
  const [alerts, setAlerts] = useState<Partial<Record<Source, MessageKey>>>({});

  // A resposta atrasada de uma árvore já desmontada não vale para a conta seguinte.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const handle = useCallback(
    (source: Source, failure: unknown) => {
      if (!mounted.current) return;
      if (failure instanceof AccountChangedError) onAccountChanged();
      else if (failure instanceof UnauthorizedError) onUnauthorized();
      else setAlerts((current) => ({ ...current, [source]: describeFailure(failure) }));
    },
    [onUnauthorized, onAccountChanged],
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
