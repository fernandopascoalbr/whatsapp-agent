import { type FormEvent, useEffect, useId, useRef, useState } from 'react';
import { type Alerts, describeFailure } from '../../shared/alerts';
import { AccountChangedError, UnauthorizedError, useAccountName } from '../../shared/api';
import { type MessageKey, useI18n } from '../../shared/i18n';
import { usePolling } from '../../shared/polling';
import { Alert, Badge, Button, Card, CardTitle, Input, Label } from '../../shared/ui';
import {
  createAccount,
  fetchAccounts,
  type ManagedAccount,
  setAccountStatus,
  setProvisionalPassword,
} from './management-api';

/**
 * Um pedido da gestão por vez em cada formulário, com o resultado exibido junto dele. A lista é
 * relida também na falha: o pedido pode ter surtido efeito sem a resposta chegar.
 */
function useAction(alerts: Alerts, reload: () => Promise<void>) {
  const [result, setResult] = useState<{
    error?: MessageKey;
    done?: MessageKey;
  }>({});
  const [busy, setBusy] = useState(false);

  async function run(request: () => Promise<unknown>, done?: MessageKey): Promise<boolean> {
    if (busy) return false;
    setBusy(true);
    setResult({});
    let succeeded = false;
    try {
      await request();
      succeeded = true;
      setResult({ done });
    } catch (failure) {
      if (failure instanceof UnauthorizedError || failure instanceof AccountChangedError) {
        alerts.handle('action', failure);
        return false;
      }
      setResult({ error: describeFailure(failure) });
    }
    await reload();
    setBusy(false);
    return succeeded;
  }

  return { ...result, busy, run };
}

function Result({ error, done }: { error?: MessageKey; done?: MessageKey }) {
  const { t } = useI18n();
  return (
    <>
      {error && (
        <Alert role="alert" variant="destructive" className="w-full">
          {t(error)}
        </Alert>
      )}
      {done && (
        <Alert role="status" className="w-full">
          {t(done)}
        </Alert>
      )}
    </>
  );
}

interface ActionProps {
  alerts: Alerts;
  reload: () => Promise<void>;
}

function NewAccount({ alerts, reload }: ActionProps) {
  const { t } = useI18n();
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const action = useAction(alerts, reload);
  const account = useAccountName();

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (action.busy) return;
    setPassword('');
    if (await action.run(() => createAccount(account, name, password), 'accounts.created')) {
      setName('');
    }
  }

  return (
    <form method="post" onSubmit={submit} className="flex flex-col items-start gap-3">
      <h3 className="text-base font-semibold">{t('accounts.new')}</h3>
      <Label className="w-full">
        {t('accounts.name')}
        <Input
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </Label>
      <Label className="w-full">
        {t('accounts.password')}
        <Input
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
      </Label>
      <Button type="submit" aria-disabled={action.busy}>
        {t('accounts.create')}
      </Button>
      <Result error={action.error} done={action.done} />
    </form>
  );
}

/** Desativar ou reativar e definir nova senha provisória de uma conta comum. */
function AccountActions({
  account,
  describedBy,
  alerts,
  reload,
}: ActionProps & { account: ManagedAccount; describedBy: string }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  // A redefinição desconecta o WhatsApp da conta: só age depois da confirmação (FR-010).
  const [confirming, setConfirming] = useState(false);
  const action = useAction(alerts, reload);
  const screen = useAccountName();
  const toggle = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const disabled = account.status === 'disabled';

  useEffect(() => {
    if (confirming) cancel.current?.focus();
  }, [confirming]);

  function ask(event: FormEvent) {
    event.preventDefault();
    if (!action.busy) setConfirming(true);
  }

  function dismiss() {
    setConfirming(false);
    setPassword('');
    toggle.current?.focus();
  }

  async function submit() {
    if (action.busy) return;
    const secret = password;
    setPassword('');
    setConfirming(false);
    const request = () => setProvisionalPassword(screen, account.name, secret);
    if (await action.run(request, 'accounts.passwordSet')) {
      setOpen(false);
      // O formulário sai da tela: o foco volta ao botão que o abriu.
      toggle.current?.focus();
    }
  }

  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="secondary"
          aria-describedby={describedBy}
          aria-disabled={action.busy}
          onClick={() =>
            action.run(() => setAccountStatus(screen, account.name, disabled ? 'active' : 'disabled'))
          }
        >
          {t(disabled ? 'accounts.reactivate' : 'accounts.deactivate')}
        </Button>
        <Button
          ref={toggle}
          variant="secondary"
          aria-describedby={describedBy}
          aria-expanded={open}
          onClick={() => {
            setPassword('');
            setConfirming(false);
            setOpen((current) => !current);
          }}
        >
          {t('accounts.newPassword')}
        </Button>
      </div>
      {open && !confirming && (
        <form method="post" onSubmit={ask} className="flex w-full flex-col items-start gap-3">
          <Label className="w-full">
            {t('accounts.newPassword')}
            <Input
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </Label>
          <Button type="submit" aria-disabled={action.busy}>
            {t('accounts.savePassword')}
          </Button>
        </form>
      )}
      {open && confirming && (
        <div
          role="group"
          aria-label={t('accounts.confirmRegion')}
          className="flex w-full flex-col items-start gap-3"
        >
          <p>{t('accounts.confirmReset')}</p>
          <div className="flex flex-wrap gap-2">
            <Button aria-disabled={action.busy} onClick={submit}>
              {t('accounts.confirm')}
            </Button>
            <Button ref={cancel} variant="secondary" onClick={dismiss}>
              {t('accounts.cancel')}
            </Button>
          </div>
        </div>
      )}
      <Result error={action.error} done={action.done} />
    </>
  );
}

function AccountItem({ account, ...actions }: ActionProps & { account: ManagedAccount }) {
  const { t, formatDate } = useI18n();
  const nameId = useId();
  const common = account.role === 'common';
  const active = account.status === 'active';
  return (
    <li
      aria-label={account.name}
      className="flex flex-col items-start gap-2 border-t border-border pt-3"
    >
      <p id={nameId} className="w-full font-semibold wrap-anywhere">
        {account.name}
      </p>
      <p className="text-sm">
        {t('accounts.role', {
          role: t(common ? 'accounts.role.common' : 'accounts.role.administrator'),
        })}
      </p>
      <Badge variant={active ? 'success' : 'muted'}>
        {t(active ? 'accounts.state.active' : 'accounts.state.disabled')}
      </Badge>
      <p className="text-sm">{t('accounts.createdAt', { date: formatDate(account.createdAt) })}</p>
      {/* A conta do administrador não é gerida por aqui (US4.6). */}
      {common && <AccountActions account={account} describedBy={nameId} {...actions} />}
    </li>
  );
}

/** Gestão de contas do administrador. A falha da consulta vira alerta, exibido pela composição. */
export function AccountsPanel({ alerts }: { alerts: Alerts }) {
  const { t } = useI18n();
  const account = useAccountName();
  const [accounts, setAccounts] = useState<ManagedAccount[]>();
  // Só vale a consulta mais recente: a que partiu antes de uma ação não desfaz o resultado dela.
  const latest = useRef(0);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  async function reload() {
    if (!mounted.current) return;
    const asked = (latest.current += 1);
    const stale = () => !mounted.current || asked !== latest.current;
    try {
      const next = await fetchAccounts(account);
      if (stale()) return;
      setAccounts(next);
      alerts.clear('accounts');
    } catch (failure) {
      if (!stale()) alerts.handle('accounts', failure);
    }
  }

  usePolling(reload, 10_000);

  return (
    <Card aria-label={t('accounts.region')}>
      <CardTitle>{t('accounts.heading')}</CardTitle>
      <NewAccount alerts={alerts} reload={reload} />
      {accounts && (
        <ul className="flex flex-col gap-3">
          {accounts.map((account) => (
            <AccountItem key={account.name} account={account} alerts={alerts} reload={reload} />
          ))}
        </ul>
      )}
    </Card>
  );
}
