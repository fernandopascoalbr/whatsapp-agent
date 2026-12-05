import { type FormEvent, useCallback, useEffect, useState } from 'react';
import {
  checkAccess,
  disconnectSession,
  fetchNotices,
  fetchSession,
  login,
  logout,
  type Notices,
  RequestError,
  requestPairing,
  type SessionState,
  UnauthorizedError,
} from './api';
import { usePolling } from './usePolling';

const STATES: Record<SessionState, string> = {
  connected: 'conectado',
  connecting: 'conectando',
  disconnected: 'não conectado',
  integration_unavailable: 'integração indisponível',
};

function describeFailure(error: unknown): string {
  if (error instanceof RequestError && error.status === 409) return 'Já há um número conectado.';
  if (error instanceof RequestError && error.status === 503) {
    return 'Integração de WhatsApp indisponível.';
  }
  return 'Não foi possível concluir a operação.';
}

function Login({ onEnter }: { onEnter: () => void }) {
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

function NoticesTable({ notices }: { notices: Notices }) {
  const entries = Object.entries(notices.types);
  if (entries.length === 0) return <p>Nenhum aviso recebido.</p>;
  return (
    <table>
      <thead>
        <tr>
          <th>Tipo</th>
          <th>Último recebimento</th>
          <th>Quantidade</th>
        </tr>
      </thead>
      <tbody>
        {entries.map(([type, entry]) => (
          <tr key={type}>
            <td>{type}</td>
            <td>{new Date(entry.lastReceivedAt).toLocaleString('pt-BR')}</td>
            <td>{entry.count}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Session({ onLeave }: { onLeave: () => void }) {
  const [state, setState] = useState<SessionState>();
  const [qrCode, setQrCode] = useState<string | null>(null);
  const [notices, setNotices] = useState<Notices>();
  const [error, setError] = useState<string>();
  const [hint, setHint] = useState(false);
  const [busy, setBusy] = useState(false);

  const handle = useCallback(
    (failure: unknown) => {
      if (failure instanceof UnauthorizedError) onLeave();
      else setError(describeFailure(failure));
    },
    [onLeave],
  );

  usePolling(
    async (isCurrent) => {
      try {
        const next = await fetchSession();
        if (!isCurrent()) return;
        setState(next);
        if (next !== 'connecting') {
          setQrCode(null);
          setHint(false);
        }
      } catch (failure) {
        if (!isCurrent()) return;
        setState(undefined);
        handle(failure);
      }
    },
    3000,
    { active: !busy },
  );

  async function pairing(isCurrent: () => boolean) {
    try {
      const next = await requestPairing();
      if (!isCurrent()) return;
      setError(undefined);
      setState('connecting');
      setQrCode(next);
      setHint(next === null);
    } catch (failure) {
      if (isCurrent()) handle(failure);
    }
  }

  // O QR expira: enquanto conectando, pede o vigente. Pausado durante as ações do operador, para
  // nenhum pedido de pareamento sair depois de desconectar.
  usePolling(pairing, 5000, { active: !busy && state === 'connecting', immediate: qrCode === null });

  usePolling(async (isCurrent) => {
    try {
      const next = await fetchNotices();
      if (isCurrent()) setNotices(next);
    } catch (failure) {
      if (isCurrent()) handle(failure);
    }
  }, 5000);

  async function act(action: () => Promise<void>) {
    setBusy(true);
    setError(undefined);
    await action();
    setBusy(false);
  }

  const pair = () => act(() => pairing(() => true));

  const disconnect = () =>
    act(async () => {
      try {
        await disconnectSession();
        setState('disconnected');
        setQrCode(null);
        setHint(false);
      } catch (failure) {
        handle(failure);
      }
    });

  const leave = () => act(() => logout().then(onLeave, handle));

  return (
    <>
      <p data-testid="session-state">Sessão: {state ? STATES[state] : 'verificando'}</p>
      <button type="button" onClick={pair} disabled={busy || state === 'connected'}>
        Parear
      </button>
      <button type="button" onClick={disconnect} disabled={busy}>
        Desconectar
      </button>
      <button type="button" onClick={leave} disabled={busy}>
        Sair
      </button>
      {error && <p role="alert">{error}</p>}
      {hint && (
        <p role="status">
          QR code ainda não disponível. Se continuar assim, desconecte e pareie novamente.
        </p>
      )}
      {qrCode && <img src={qrCode} alt="QR code de pareamento" width={264} height={264} />}
      <h3>Avisos recebidos</h3>
      {notices && <NoticesTable notices={notices} />}
    </>
  );
}

export function OperatorPanel() {
  const [access, setAccess] = useState<'checking' | 'anonymous' | 'authenticated'>('checking');
  const leave = useCallback(() => setAccess('anonymous'), []);

  useEffect(() => {
    checkAccess().then(
      () => setAccess('authenticated'),
      () => setAccess('anonymous'),
    );
  }, []);

  return (
    <section aria-label="Operador">
      <h2>Operador</h2>
      {access === 'anonymous' && <Login onEnter={() => setAccess('authenticated')} />}
      {access === 'authenticated' && <Session onLeave={leave} />}
    </section>
  );
}
