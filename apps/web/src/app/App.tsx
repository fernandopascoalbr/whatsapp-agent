import { StatusPanel } from '../features/status';
import { OperatorPanel } from './OperatorPanel';

export function App() {
  return (
    <main>
      <h1>WhatsApp Agent</h1>
      <StatusPanel />
      <OperatorPanel />
    </main>
  );
}
