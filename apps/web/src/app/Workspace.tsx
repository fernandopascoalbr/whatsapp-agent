import { useEffect, useState } from 'react';
import { AccountsPanel, ChangePassword, type Identity, logout } from '../features/accounts';
import { NoticesPanel } from '../features/notices';
import { SessionPanel } from '../features/session';
import { type Alerts, useAlerts } from '../shared/alerts';
import { type MessageKey, useI18n } from '../shared/i18n';
import { Alert, Button, Card, CardTitle } from '../shared/ui';

/** Sessão de WhatsApp e avisos do administrador: as áreas são ligadas aqui, por propriedades. */
function WhatsApp({ alerts }: { alerts: Alerts }) {
  const { t } = useI18n();
  return (
    <Card aria-label={t('whatsapp.region')}>
      <CardTitle>{t('whatsapp.heading')}</CardTitle>
      <SessionPanel alerts={alerts} />
      <NoticesPanel alerts={alerts} />
    </Card>
  );
}

interface Props {
  identity: Identity;
  /** Falha da última conferência do acesso. */
  failure: unknown;
  onLeave: (notice?: MessageKey) => void;
  onPasswordChanged: () => void;
}

/** O que uma conta vê, conforme o papel e a situação da senha. Montado com `key` no nome dela. */
export function Workspace({ identity, failure, onLeave, onPasswordChanged }: Props) {
  const { t } = useI18n();
  const alerts = useAlerts(onLeave);
  const { handle, clear } = alerts;
  const [leaving, setLeaving] = useState(false);
  const provisional = identity.passwordChangeRequired;
  const administrator = identity.role === 'administrator' && !provisional;

  useEffect(() => {
    if (failure) handle('access', failure);
    else clear('access');
  }, [failure, handle, clear]);

  async function signOut() {
    setLeaving(true);
    clear('pair', 'action', 'renewal');
    try {
      await logout();
      onLeave();
    } catch (refusal) {
      handle('action', refusal);
      setLeaving(false);
    }
  }

  return (
    <>
      <Card aria-label={t('access.region')}>
        <CardTitle>{t('access.heading')}</CardTitle>
        <p data-testid="account-name" className="break-words">
          {t('account.name', { name: identity.name })}
        </p>
        {!administrator && !provisional && <p>{t('account.whatsappUnavailable')}</p>}
        {provisional && <p>{t('password.provisional')}</p>}
        <Button variant="secondary" className="self-start" onClick={signOut} disabled={leaving}>
          {t('account.signOut')}
        </Button>
        {/* Para o administrador, o alerta aparece junto da sessão de WhatsApp. */}
        {!administrator && alerts.current && (
          <Alert role="alert" variant="destructive">
            {t(alerts.current)}
          </Alert>
        )}
      </Card>
      {administrator && <WhatsApp alerts={alerts} />}
      {administrator && <AccountsPanel alerts={alerts} />}
      <Card aria-label={t('password.region')}>
        <CardTitle>{t('password.heading')}</CardTitle>
        <ChangePassword onChanged={onPasswordChanged} onEnded={onLeave} />
      </Card>
    </>
  );
}
