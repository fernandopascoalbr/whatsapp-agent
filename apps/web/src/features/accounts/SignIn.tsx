import { type FormEvent, useState } from 'react';
import { describeFailure } from '../../shared/alerts';
import { type MessageKey, useI18n } from '../../shared/i18n';
import { Alert, Button, Input, Label } from '../../shared/ui';
import { type Identity, login } from './api';

interface Props {
  /** Por que o acesso anterior acabou. */
  notice?: MessageKey;
  onEnter: (identity: Identity) => void;
}

export function SignIn({ notice, onEnter }: Props) {
  const { t } = useI18n();
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(notice);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(undefined);
    setPassword('');
    try {
      onEnter(await login(name, password));
    } catch (failure) {
      const message = describeFailure(failure);
      setError(message === 'error.generic' ? 'signIn.failed' : message);
      setBusy(false);
    }
  }

  return (
    // Campos sem `name`: nada vai para a URL, nem se o envio escapar do script.
    <form method="post" onSubmit={submit} className="flex flex-col items-start gap-3">
      <Label className="w-full">
        {t('signIn.name')}
        <Input
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </Label>
      <Label className="w-full">
        {t('signIn.password')}
        <Input
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
      </Label>
      <Button type="submit" aria-disabled={busy}>
        {t('signIn.submit')}
      </Button>
      {error && (
        <Alert role="alert" variant="destructive" className="w-full">
          {t(error)}
        </Alert>
      )}
    </form>
  );
}
