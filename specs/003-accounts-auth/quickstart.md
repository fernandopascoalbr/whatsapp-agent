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

Fase 7, 2026-12-05, em macOS (arm64), Docker Engine 28.3.2. Somente dados sintéticos.

| Verificação | Resultado |
|---|---|
| `pnpm verify:real` | código 0: `test:storage` (45 testes), `test:browser` (219 casos) e `test:environment` com os seis cenários |
| `atualizacao` (001) e `atualizacao-002` (`c8ed978`) | ok em 83 s e 59 s: avisos, instância sintética e volumes preservados; na 002, sem editar o `.env`; o segredo de operador remanescente não dá acesso |
| `novo` | ok em 215 s: saudável sem administrador, 100 avisos contados antes dele, criação única, conta comum recusada nas 8 operações do administrador, bloqueio e `admin:recover` sem reiniciar o backend, acesso vencido reprova `check:retention` |
| `indisponibilidade` | ok em 308 s: `503` em login, sessão, pareamento e avisos, `administrator: unknown`, `admin:recover` sem efeito; armazenamento parado recuperado em 951 ms e congelado em 221 ms, sem reinício |
| `prazo` e `credencial` | ok: falhas permanentes reprovadas entre 172,6 s e 173,5 s após o build |
| `COMPOSE_PROJECT_NAME=whatsapp-agent-003 pnpm run pipeline` | código 0: `pnpm verify` (web 248 testes, backend 428) e cinco partes saudáveis |
| `pnpm check:env`, `check:secrets`, `check:retention` (mesmo projeto) | código 0; zero ocorrências de segredos; retenção `ok` |

**Desvio**: o ambiente manual foi o projeto novo `whatsapp-agent-003`, com `.env` sintético deste
worktree, e não o `whatsapp-agent-002` (docs/decisoes.md). **Não coberto**: subir o código atual sobre
os volumes `whatsapp-agent-002_*` já existentes; a atualização a partir da 002 é provada por
`atualizacao-002`, que constrói a 002 e cria os próprios volumes. Os passos manuais 3 a 6 da tabela
acima não foram repetidos no ambiente manual: os fluxos são cobertos por `novo` e `test:browser`;
`pnpm admin:*` com terminal real fica na validação humana (SC-001).
