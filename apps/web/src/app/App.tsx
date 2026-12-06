import { useState } from 'react';
import { SignIn, useAccess } from '../features/accounts';
import { type Administrator, StatusPanel } from '../features/status';
import { describeFailure } from '../shared/alerts';
import { LanguageSelector, PRODUCT_NAME, useI18n } from '../shared/i18n';
import { Alert, Card, CardTitle } from '../shared/ui';
import { Workspace } from './Workspace';

/** Login ou área da conta, conforme a situação do acesso. */
function AccessArea({ access }: { access: ReturnType<typeof useAccess> }) {
  const { t } = useI18n();
  const { state, enter, leave, passwordChanged, recheck } = access;

  if (state.status === 'signed-in') {
    return (
      // A chave no nome desmonta tudo quando a conta muda: nada de uma sobra para outra.
      <Workspace
        key={state.identity.name}
        identity={state.identity}
        failure={state.failure}
        onLeave={leave}
        onAccountChanged={recheck}
        onPasswordChanged={passwordChanged}
      />
    );
  }
  return (
    <Card aria-label={t('access.region')}>
      <CardTitle>{t('access.heading')}</CardTitle>
      {state.status === 'anonymous' && <SignIn notice={state.notice} onEnter={enter} />}
      {state.status === 'unavailable' && (
        <Alert role="alert" variant="destructive">
          {t(describeFailure(state.failure))}
        </Alert>
      )}
    </Card>
  );
}

/** Moldura comum: nome do produto, troca de idioma e conteúdo com largura de leitura limitada. */
export function App() {
  const { t } = useI18n();
  const [administrator, setAdministrator] = useState<Administrator>('unknown');
  const access = useAccess();

  return (
    <>
      <header className="mx-auto flex w-full max-w-[48rem] flex-wrap items-center justify-between gap-3 px-4 pt-4">
        <h1 className="text-xl font-bold">{PRODUCT_NAME}</h1>
        <LanguageSelector />
      </header>
      <main className="mx-auto flex w-full max-w-[48rem] flex-col gap-4 p-4">
        <StatusPanel onAdministrator={setAdministrator} />
        {administrator === 'missing' && access.state.status !== 'signed-in' && (
          <Alert role="status">{t('status.administratorMissing')}</Alert>
        )}
        <AccessArea access={access} />
      </main>
    </>
  );
}
