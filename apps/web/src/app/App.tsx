import { StatusPanel } from '../features/status';
import { LanguageSelector, PRODUCT_NAME } from '../shared/i18n';
import { OperatorPanel } from './OperatorPanel';

export function App() {
  return (
    <>
      <header>
        <h1>{PRODUCT_NAME}</h1>
        <LanguageSelector />
      </header>
      <main>
        <StatusPanel />
        <OperatorPanel />
      </main>
    </>
  );
}
