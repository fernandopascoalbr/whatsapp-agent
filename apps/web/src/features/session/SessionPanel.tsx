import { useState } from 'react';
import type { Alerts } from '../../shared/alerts';
import { RequestError } from '../../shared/api';
import { type MessageKey, useI18n } from '../../shared/i18n';
import { usePolling } from '../../shared/polling';
import { Alert, Badge, type BadgeVariant, Button } from '../../shared/ui';
import { disconnectSession, fetchSession, requestPairing, type SessionState } from './api';
import { QrCode } from './QrCode';

const STATES: Record<SessionState, MessageKey> = {
  connected: 'session.state.connected',
  connecting: 'session.state.connecting',
  disconnected: 'session.state.disconnected',
  integration_unavailable: 'session.state.integrationUnavailable',
  unknown: 'state.unknown',
};

const TONES: Record<SessionState, BadgeVariant> = {
  connected: 'success',
  connecting: 'warning',
  disconnected: 'muted',
  integration_unavailable: 'destructive',
  unknown: 'muted',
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
        <Badge variant={state ? TONES[state] : 'muted'}>
          {t('session.status', { state: t(state ? STATES[state] : 'state.checking') })}
        </Badge>
      </p>
      <div className="flex flex-wrap gap-2">
        <Button onClick={pair} disabled={busy || state === 'connected'}>
          {t('session.pair')}
        </Button>
        <Button variant="secondary" onClick={disconnect} disabled={busy}>
          {t('session.disconnect')}
        </Button>
        <Button variant="secondary" onClick={leave} disabled={busy}>
          {t('operator.signOut')}
        </Button>
      </div>
      {alerts.current && (
        <Alert role="alert" variant="destructive">
          {t(alerts.current)}
        </Alert>
      )}
      {hint && <Alert role="status">{t('session.noQr')}</Alert>}
      {qrCode && <QrCode src={qrCode} alt={t('session.qrAlt')} />}
    </>
  );
}
