import { type FormEvent, useCallback, useState } from 'react';
import { describeFailure } from '../../shared/alerts';
import { RequestError, useAccountName } from '../../shared/api';
import { type MessageKey, useI18n } from '../../shared/i18n';
import { usePolling } from '../../shared/polling';
import { Alert, Badge, Button, Input, Label } from '../../shared/ui';
import {
  type CredentialItem,
  type Credentials,
  deleteCredential,
  fetchCredentials,
  PROVIDERS,
  type Provider,
  putCredential,
  TOKEN_MAX,
  TOKEN_MIN,
} from './api';

const REFRESH_MS = 15_000;

/** Um provedor: o token digitado só vive no estado até o envio e nunca volta da API (só a máscara). */
function ProviderRow({
  provider,
  item,
  disabled,
  onChanged,
  onFailure,
}: {
  provider: Provider;
  item: CredentialItem | undefined;
  disabled: boolean;
  onChanged: () => void;
  onFailure: (failure: unknown) => void;
}) {
  const { t } = useI18n();
  const account = useAccountName();
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<MessageKey>();
  const [done, setDone] = useState<MessageKey>();

  async function run(request: () => Promise<unknown>, success: MessageKey) {
    if (busy) return;
    setBusy(true);
    setProblem(undefined);
    setDone(undefined);
    try {
      await request();
      setDone(success);
      onChanged();
    } catch (failure) {
      if (failure instanceof RequestError) setProblem(describeFailure(failure));
      else onFailure(failure);
    } finally {
      setBusy(false);
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (disabled) return;
    const value = token.trim();
    if (value.length < TOKEN_MIN || value.length > TOKEN_MAX) {
      setDone(undefined);
      setProblem('agent.providers.invalid');
      return;
    }
    // O valor digitado sai do estado já no envio, qualquer que seja o resultado.
    setToken('');
    await run(() => putCredential(account, provider, value), 'agent.providers.saved');
  }

  const name = t(`agent.provider.${provider}`);
  return (
    <li className="flex flex-col gap-2 rounded-md border border-input bg-card p-3">
      <span className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{name}</span>
        {item ? (
          <>
            <span className="break-all text-sm" data-testid={`mask-${provider}`}>
              {item.mask}
            </span>
            <Badge variant={item.state === 'ok' ? 'success' : 'destructive'}>
              {t(item.state === 'ok' ? 'agent.providers.ok' : 'agent.providers.unreadable')}
            </Badge>
          </>
        ) : (
          <Badge>{t('agent.providers.none')}</Badge>
        )}
      </span>
      {item?.state === 'unreadable' && (
        <p className="text-sm">{t('agent.providers.unreadableHint')}</p>
      )}
      <form method="post" onSubmit={save} autoComplete="off" className="flex flex-col items-start gap-2">
        <Label className="w-full max-w-md">
          {t('agent.providers.token', { provider: name })}
          <Input
            type="password"
            autoComplete="off"
            value={token}
            disabled={disabled}
            onChange={(event) => {
              setToken(event.target.value);
              setProblem(undefined);
              setDone(undefined);
            }}
          />
        </Label>
        <span className="flex flex-wrap gap-2">
          <Button type="submit" aria-disabled={busy || disabled}>
            {t(item ? 'agent.providers.replace' : 'agent.providers.save', { provider: name })}
          </Button>
          {item && (
            <Button
              type="button"
              variant="secondary"
              aria-disabled={busy}
              onClick={() => void run(() => deleteCredential(account, provider), 'agent.providers.removed')}
            >
              {t('agent.providers.remove', { provider: name })}
            </Button>
          )}
        </span>
      </form>
      {problem && <Alert role="alert" variant="destructive">{t(problem)}</Alert>}
      {done && <Alert role="status">{t(done)}</Alert>}
    </li>
  );
}

/** Aba Provedores: tokens da dona, mascarados; sem a chave do ambiente nada é aceito. */
export function Providers({
  onFailure,
  onChanged,
}: {
  onFailure: (failure: unknown) => void;
  onChanged: () => void;
}) {
  const { t } = useI18n();
  const account = useAccountName();
  const [credentials, setCredentials] = useState<Credentials>();
  const refresh = useCallback(
    async (isCurrent: () => boolean) => {
      try {
        const next = await fetchCredentials(account);
        if (isCurrent()) setCredentials(next);
      } catch (failure) {
        if (isCurrent()) onFailure(failure);
      }
    },
    [account, onFailure],
  );
  usePolling(refresh, REFRESH_MS);
  const changed = () => {
    void refresh(() => true);
    onChanged();
  };

  if (!credentials) return null;
  return (
    <section aria-label={t('agent.providers.region')} className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">{t('agent.providers.help')}</p>
      {!credentials.available && (
        <Alert role="alert">{t('agent.providers.keyMissing')}</Alert>
      )}
      <ul className="flex flex-col gap-3">
        {PROVIDERS.map((provider) => (
          <ProviderRow
            key={provider}
            provider={provider}
            item={credentials.items.find((item) => item.provider === provider)}
            disabled={!credentials.available}
            onChanged={changed}
            onFailure={onFailure}
          />
        ))}
      </ul>
    </section>
  );
}
