# Quickstart: Caixa de entrada

Somente dados sintéticos; sem `.env` real e sem número real.

1. `pnpm install --frozen-lockfile && pnpm verify`
2. `pnpm test:storage` (travas, selagem, retenção, SC-010)
3. `pnpm test:browser`
4. `pnpm test:environment caixa-de-entrada atualizacao-004` (projetos descartáveis)
5. `pnpm verify:real` completo antes do PR

Resultados da execução final são acrescentados abaixo pela última fase.

## Resultados da verificação final (T059)

Executados no commit `f2255bb` (código; os commits seguintes só alteram documentação):

- `pnpm verify` (lint, testes, build): código 0.
- `pnpm verify:real` inteiro (`test:storage` com SC-010, `test:browser`, `test:environment` com os dez
  cenários, incluindo `atualizacao-004` e `caixa-de-entrada`): código 0.
- Nenhum projeto `whatsapp-agent-verify-*` nem `whatsapp-agent-storage-test` restou (contêineres e volumes);
  `git status` sem `.env`.
