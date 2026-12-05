# Contrato: configuração, comandos e ambiente

## Itens de `.env` (copiado de `.env.example`)

| Item | Obrigatório | Segredo | Usado por | Exemplo | Regra |
|---|---|---|---|---|---|
| `OPERATOR_SECRET` | sim | sim | backend | `CHANGE_ME_operator_secret` | trocar |
| `EVOLUTION_API_KEY` | sim | sim | backend, evolution (`AUTHENTICATION_API_KEY`) | `CHANGE_ME_evolution_api_key` | trocar |
| `WEBHOOK_SECRET` | sim | sim | backend | `CHANGE_ME_webhook_secret` | trocar |
| `POSTGRES_PASSWORD` | sim | sim | postgres, evolution | `CHANGE_ME_postgres_password` | trocar; somente `A-Z a-z 0-9 _ -` |
| `WEB_PORT` | não (padrão `8080`) | não | web (publicação) | `8080` | inteiro 1024-65535 |

Valores não podem conter `$` (interpolação do compose). Gerar com `openssl rand -hex 32`.
Variáveis do shell têm precedência sobre o `.env` (comportamento do compose).
`WEBHOOK_SECRET` chega à Evolution pela chamada de criação da instância; alterá-lo exige desconectar
e parear novamente.
`POSTGRES_PASSWORD` só vale na criação do volume; alterá-lo exige `env:clean`.

## Validação

- Compose: obrigatórios com `${NOME:?defina NOME no .env}`; nenhum segredo com valor padrão.
- `infra/scripts/preflight.mjs` (antes de `env:up`/`env:dev`): reporta **todos** os itens ausentes,
  vazios, com prefixo `CHANGE_ME` ou fora da regra, só pelo nome; saída diferente de zero.
- Backend: repete a validação dos itens que usa e não inicia.

## Comandos (raiz do repositório)

| Comando | Efeito |
|---|---|
| `pnpm install --frozen-lockfile` | instala exatamente o travado; falha com lockfile desatualizado ou Node fora de `>=24.4.0 <25` |
| `pnpm lint` | ESLint em `apps/*` e `infra` |
| `pnpm test` | testes de `apps/web`, `apps/backend`, `infra`; sem Docker, rede ou segredos |
| `pnpm build` | build de `apps/web` e `apps/backend`; checagem de sintaxe de `infra` |
| `pnpm verify` | `lint`, `test`, `build`, nessa ordem |
| `pnpm env:up` | preflight; `docker compose up --build --detach --wait` (execução construída) |
| `pnpm env:dev` | preflight; `docker compose -f compose.yaml -f compose.dev.yaml up --build --watch` |
| `pnpm env:ps` | estado e saúde de cada parte |
| `pnpm env:logs [serviço]` | logs |
| `pnpm env:down` | para e remove contêineres; preserva volumes |
| `pnpm env:clean` | `down --volumes --remove-orphans`: apaga todos os dados locais |
| `pnpm run pipeline` | `pnpm install --frozen-lockfile && pnpm verify && pnpm env:up`. O `run` é obrigatório: `pipeline` é também comando nativo do pnpm ([research R14](../research.md)) |
| `pnpm check:env` | confere compose: portas, redes, imagens, volumes (exige Docker) |
| `pnpm check:secrets` | procura os valores dos segredos do `.env` nos logs e no conteúdo servido por `web`, e arquivos `.env*` nas imagens próprias; informa só nome e local |
| `pnpm check:retention` | conta linhas das tabelas proibidas e valida o formato de `notices.json` |

`env:*` e `check:*` usam apenas Node e Docker (funcionam sem `node_modules`).
`pnpm env:up` falha se um build falhar ou uma parte não ficar saudável, e mostra o nome da parte.

## Portas publicadas

| Host | Contêiner | Motivo |
|---|---|---|
| `127.0.0.1:${WEB_PORT:-8080}` | `web:8080` | o navegador do desenvolvedor abre a interface e chega ao backend por `/api/` |

Nenhuma outra. Porta ocupada: alterar `WEB_PORT` no `.env`.
