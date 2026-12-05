import { type FormEvent, useState } from 'react';
import { type MessageKey, useI18n } from '../../shared/i18n';
import { Alert, Button, Input, Label } from '../../shared/ui';
import { login } from './api';

export function Login({ onEnter }: { onEnter: () => void }) {
  const { t } = useI18n();
  const [secret, setSecret] = useState('');
  const [error, setError] = useState<MessageKey>();

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(undefined);
    const result = await login(secret);
    setSecret('');
    if (result === 'ok') onEnter();
    else setError(result === 'denied' ? 'operator.accessDenied' : 'operator.signInFailed');
  }

  return (
    // Campo sem `name`: o segredo nunca vai para a URL, nem se o envio escapar do script.
    <form method="post" onSubmit={submit} className="flex flex-col items-start gap-3">
      <Label className="w-full">
        {t('operator.secret')}
        <Input
          type="password"
          autoComplete="off"
          value={secret}
          onChange={(event) => setSecret(event.target.value)}
        />
      </Label>
      <Button type="submit">{t('operator.signIn')}</Button>
      {error && (
        <Alert role="alert" variant="destructive" className="w-full">
          {t(error)}
        </Alert>
      )}
    </form>
  );
}
