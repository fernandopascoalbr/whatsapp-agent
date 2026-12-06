import { useEffect, useState } from 'react';
import { AgentPanel } from '../features/agent';
import { AccountsPanel, ChangePassword, type Identity, logout } from '../features/accounts';
import { InboxPanel } from '../features/inbox';
import { NoticesPanel } from '../features/notices';
import { SessionPanel } from '../features/session';
import { type Alerts, useAlerts } from '../shared/alerts';
import { AccountProvider } from '../shared/api';
import { type MessageKey, useI18n } from '../shared/i18n';
import { Alert, Button, Card, CardTitle } from '../shared/ui';

/** Sessão de WhatsApp e avisos da própria conta: as áreas são ligadas aqui, por propriedades. */
function WhatsApp({ alerts }: { alerts: Alerts }) {
  const { t } = useI18n();
  return (
    <Card aria-label={t('whatsapp.region')}>
      <CardTitle>{t('whatsapp.heading')}</CardTitle>
      <SessionPanel alerts={alerts} />
      <NoticesPanel alerts={alerts} />
      <InboxPanel alerts={alerts} />
    </Card>
  );
}

/** Agente de IA: cartão próprio, ligado aqui por propriedades. */
function Agent({ alerts }: { alerts: Alerts }) {
  const { t } = useI18n();
  return (
    <Card aria-label={t('agent.card')}>
      <CardTitle>{t('agent.cardTitle')}</CardTitle>
      <AgentPanel alerts={alerts} />
    </Card>
  );
}

interface Props {
  identity: Identity;
  /** Falha da última conferência do acesso. */
  failure: unknown;
  onLeave: (notice?: MessageKey) => void;
  onPasswordChanged: () => void;
  /** O acesso é de outra conta que a da tela: a tela é descartada e o acesso, conferido. */
  onAccountChanged: () => void;
}

/** O que uma conta vê, conforme o papel e a situação da senha. Montado com `key` no nome dela. */
export function Workspace({
  identity,
  failure,
  onLeave,
  onPasswordChanged,
  onAccountChanged,
}: Props) {
  const { t } = useI18n();
  const alerts = useAlerts(onLeave, onAccountChanged);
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
      await logout(identity.name);
      onLeave();
    } catch (refusal) {
      handle('action', refusal);
      setLeaving(false);
    }
  }

  return (
    <AccountProvider name={identity.name}>
      <Card aria-label={t('access.region')}>
        <CardTitle>{t('access.heading')}</CardTitle>
        <p data-testid="account-name" className="break-words">
          {t('account.name', { name: identity.name })}
        </p>
        {provisional && <p>{t('password.provisional')}</p>}
        <Button variant="secondary" className="self-start" onClick={signOut} disabled={leaving}>
          {t('account.signOut')}
        </Button>
        {/* Com a área de WhatsApp, o alerta aparece junto dela. */}
        {provisional && alerts.current && (
          <Alert role="alert" variant="destructive">
            {t(alerts.current)}
          </Alert>
        )}
      </Card>
      {!provisional && <WhatsApp alerts={alerts} />}
      {administrator && <AccountsPanel alerts={alerts} />}
      {!provisional && <Agent alerts={alerts} />}
      <Card aria-label={t('password.region')}>
        <CardTitle>{t('password.heading')}</CardTitle>
        <ChangePassword
          onChanged={onPasswordChanged}
          onEnded={onLeave}
          onAccountChanged={onAccountChanged}
        />
      </Card>
    </AccountProvider>
  );
}
