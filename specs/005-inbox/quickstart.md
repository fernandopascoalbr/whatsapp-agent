# Quickstart: Caixa de entrada

Somente dados sintéticos; sem `.env` real e sem número real.

1. `pnpm install --frozen-lockfile && pnpm verify`
2. `pnpm test:storage` (travas, selagem, retenção, SC-010)
3. `pnpm test:browser`
4. `pnpm test:environment caixa-de-entrada atualizacao-004` (projetos descartáveis)
5. `pnpm verify:real` completo antes do PR

Resultados da execução final são acrescentados abaixo pela última fase.
