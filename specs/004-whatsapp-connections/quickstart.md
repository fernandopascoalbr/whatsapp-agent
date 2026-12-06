# Quickstart de validação

Pré-requisitos da 003. Somente dados sintéticos. Não há ambiente manual persistente: os cenários de
`pnpm test:environment` sobem projetos descartáveis e os removem.

| Passo | Comando | Esperado |
|---|---|---|
| 1 | `pnpm install --frozen-lockfile && pnpm verify` | código 0, sem Docker, rede ou `.env` |
| 2 | `pnpm test:storage` | etapa 4 sobre dados da 003, falha sem efeito, condições de acesso e concorrência |
| 3 | `pnpm test:browser` | área de WhatsApp por conta, confirmação da redefinição, troca de conta entre abas, 320 a 1920 |
| 4 | `pnpm test:environment atualizacao-003 conexoes` | atualização sem novo pareamento nem edição; contas isoladas, redefinição e resíduo na Evolution real |
| 5 | `pnpm verify:real` | tudo, inclusive os cenários anteriores |

## Resultados

Executados em 2026-12-06, somente com dados sintéticos e sem número real:

- `pnpm verify` (lint, testes e build): código 0 (infra 401, web 282, backend 603 testes).
- `pnpm verify:real`: código 0, com `test:storage`, `test:browser` e todos os cenários de
  `test:environment` (`atualizacao`, `atualizacao-002`, `atualizacao-003`, `novo`, `indisponibilidade`,
  `prazo`, `credencial`, `conexoes`). Os cenários executam `check:env`, `check:secrets` e
  `check:retention`. Nenhum projeto `whatsapp-agent-verify-*` sobrou e não há `.env` no worktree.
- Evolution real (`conexoes`): remover a instância em pareamento e a de resíduo funcionou como o
  contrato assume; o resíduo `wa-` sumiu em cerca de 36 s e `operator` permaneceu. A Evolution real
  também avisa a criação e o encerramento da instância (`connection.update`), por isso os cenários
  comparam diferenças de contagem, não valores absolutos.
- `pnpm run pipeline`, `pnpm check:env`, `pnpm check:secrets` e `pnpm check:retention` como comandos
  da raiz exigem um `.env` e o ambiente manual, que não existem aqui: não cobertos fora dos
  cenários, que já os executam em projetos descartáveis.
