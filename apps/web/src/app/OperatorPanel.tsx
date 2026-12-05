import { NoticesPanel } from '../features/notices';
import { Login, logout, useAccess } from '../features/operator';
import { SessionPanel } from '../features/session';
import { useAlerts } from '../shared/alerts';

/** O que o operador vê com acesso: as áreas são ligadas aqui, por propriedades. */
function Dashboard({ onLeave }: { onLeave: () => void }) {
  const alerts = useAlerts(onLeave);
  return (
    <>
      <SessionPanel alerts={alerts} onLogout={() => logout().then(onLeave)} />
      <NoticesPanel alerts={alerts} />
    </>
  );
}

export function OperatorPanel() {
  const { access, enter, leave } = useAccess();

  return (
    <section aria-label="Operador">
      <h2>Operador</h2>
      {access === 'anonymous' && <Login onEnter={enter} />}
      {access === 'authenticated' && <Dashboard onLeave={leave} />}
    </section>
  );
}
