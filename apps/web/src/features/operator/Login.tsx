import { type FormEvent, useState } from 'react';
import { type MessageKey, useI18n } from '../../shared/i18n';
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
    <form method="post" onSubmit={submit}>
      <label>
        {t('operator.secret')}
        <input
          type="password"
          autoComplete="off"
          value={secret}
          onChange={(event) => setSecret(event.target.value)}
        />
      </label>
      <button type="submit">{t('operator.signIn')}</button>
      {error && <p role="alert">{t(error)}</p>}
    </form>
  );
}
