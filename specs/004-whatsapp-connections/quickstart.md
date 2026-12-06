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

(preenchido na fase 5)
