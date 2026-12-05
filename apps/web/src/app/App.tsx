import { StatusPanel } from '../features/status';
import { LanguageSelector, PRODUCT_NAME } from '../shared/i18n';
import { OperatorPanel } from './OperatorPanel';

/** Moldura comum: nome do produto, troca de idioma e conteúdo com largura de leitura limitada. */
export function App() {
  return (
    <>
      <header className="mx-auto flex w-full max-w-[48rem] flex-wrap items-center justify-between gap-3 px-4 pt-4">
        <h1 className="text-xl font-bold">{PRODUCT_NAME}</h1>
        <LanguageSelector />
      </header>
      <main className="mx-auto flex w-full max-w-[48rem] flex-col gap-4 p-4">
        <StatusPanel />
        <OperatorPanel />
      </main>
    </>
  );
}
