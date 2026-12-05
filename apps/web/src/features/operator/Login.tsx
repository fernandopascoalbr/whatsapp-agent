import { type FormEvent, useState } from 'react';
import { login } from './api';

export function Login({ onEnter }: { onEnter: () => void }) {
  const [secret, setSecret] = useState('');
  const [error, setError] = useState<string>();

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(undefined);
    const result = await login(secret);
    setSecret('');
    if (result === 'ok') onEnter();
    else setError(result === 'denied' ? 'Acesso negado.' : 'Não foi possível entrar.');
  }

  return (
    // Campo sem `name`: o segredo nunca vai para a URL, nem se o envio escapar do script.
    <form method="post" onSubmit={submit}>
      <label>
        Segredo de operador
        <input
          type="password"
          autoComplete="off"
          value={secret}
          onChange={(event) => setSecret(event.target.value)}
        />
      </label>
      <button type="submit">Entrar</button>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
