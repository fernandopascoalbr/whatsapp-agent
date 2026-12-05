import { useState } from 'react';
import type { Alerts } from '../../shared/alerts';
import { RequestError } from '../../shared/api';
import { type MessageKey, useI18n } from '../../shared/i18n';
import { usePolling } from '../../shared/polling';
import { disconnectSession, fetchSession, requestPairing, type SessionState } from './api';

const STATES: Record<SessionState, MessageKey> = {
  connected: 'session.state.connected',
  connecting: 'session.state.connecting',
  disconnected: 'session.state.disconnected',
  integration_unavailable: 'session.state.integrationUnavailable',
  unknown: 'state.unknown',
};

interface Props {
  alerts: Alerts;
  onLogout: () => Promise<void>;
}

/** Sessão de WhatsApp e pareamento, com as ações do operador e o alerta visível. */
export function SessionPanel({ alerts, onLogout }: Props) {
  const { t } = useI18n();
  const { handle, clear } = alerts;
  const [state, setState] = useState<SessionState>();
  const [qrCode, setQrCode] = useState<string | null>(null);
  const [hint, setHint] = useState(false);
  const [busy, setBusy] = useState(false);

  usePolling(
    async (isCurrent) => {
      try {
        const next = await fetchSession();
        if (!isCurrent()) return;
        setState(next);
        clear('session');
        if (next !== 'connecting') {
          setQrCode(null);
          setHint(false);
          // Sem pareamento em curso, a renovação não volta a rodar para limpar o próprio alerta.
          clear('renewal');
        }
        // Com o número conectado, nenhum alerta de pareamento continua válido.
        if (next === 'connected') clear('pair');
      } catch (failure) {
        if (!isCurrent()) return;
        setState(undefined);
        handle('session', failure);
      }
    },
    3000,
    { active: !busy },
  );

  function showPairing(next: string | null) {
    setState('connecting');
    setQrCode(next);
    setHint(next === null);
  }

  async function renew(isCurrent: () => boolean) {
    try {
      const next = await requestPairing();
      if (!isCurrent()) return;
      clear('renewal');
      showPairing(next);
    } catch (failure) {
      if (!isCurrent()) return;
      // `409`: o número conectou entre duas consultas de estado; a próxima mostra isso.
      if (failure instanceof RequestError && failure.code === 'SESSION_ALREADY_CONNECTED') {
        clear('renewal');
      }
      else handle('renewal', failure);
    }
  }

  // O QR expira: enquanto conectando, pede o vigente. Pausado durante as ações do operador, para
  // nenhum pedido de pareamento sair depois de desconectar.
  usePolling(renew, 5000, { active: !busy && state === 'connecting', immediate: qrCode === null });

  async function act(action: () => Promise<void>) {
    setBusy(true);
    clear('pair', 'action', 'renewal');
    await action();
    setBusy(false);
  }

  const pair = () =>
    act(async () => {
      try {
        showPairing(await requestPairing());
      } catch (failure) {
        handle('pair', failure);
      }
    });

  const disconnect = () =>
    act(async () => {
      try {
        await disconnectSession();
        setState('disconnected');
        setQrCode(null);
        setHint(false);
      } catch (failure) {
        handle('action', failure);
      }
    });

  const leave = () => act(() => onLogout().catch((failure: unknown) => handle('action', failure)));

  return (
    <>
      <p data-testid="session-state">
        {t('session.status', { state: t(state ? STATES[state] : 'state.checking') })}
      </p>
      <button type="button" onClick={pair} disabled={busy || state === 'connected'}>
        {t('session.pair')}
      </button>
      <button type="button" onClick={disconnect} disabled={busy}>
        {t('session.disconnect')}
      </button>
      <button type="button" onClick={leave} disabled={busy}>
        {t('operator.signOut')}
      </button>
      {alerts.current && <p role="alert">{t(alerts.current)}</p>}
      {hint && <p role="status">{t('session.noQr')}</p>}
      {qrCode && <img src={qrCode} alt={t('session.qrAlt')} width={264} height={264} />}
    </>
  );
}
