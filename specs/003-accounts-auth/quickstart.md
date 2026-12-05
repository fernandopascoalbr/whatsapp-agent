# Quickstart de validação

Pré-requisitos da 002. Ambiente manual sempre com `export COMPOSE_PROJECT_NAME=whatsapp-agent-002`;
somente dados sintéticos.

| Passo | Comando ou ação | Esperado |
|---|---|---|
| 1 | `pnpm install --frozen-lockfile && pnpm verify` | código 0, sem Docker, rede ou `.env` |
| 2 | `pnpm env:up` | cinco partes saudáveis, mesmo sem administrador |
| 3 | abrir a interface | estado público e aviso de que falta criar o administrador |
| 4 | `pnpm admin:create` | pede nome e senha sem eco; repetir falha |
| 5 | entrar; criar uma conta sintética; entrar com ela; trocar a provisória | US1, US4, US5 |
| 6 | 5 senhas erradas do administrador; `pnpm admin:recover` | entra com a nova sem reiniciar nada |
| 7 | `pnpm check:env && pnpm check:secrets && pnpm check:retention` | ok |
| 8 | `pnpm verify:real` | armazenamento, navegador e ambiente (inclui atualização da 002) ok |

## Resultados

Preenchido na última fase.
