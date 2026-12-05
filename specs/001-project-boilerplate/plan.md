# Implementation Plan: Base do Projeto (Boilerplate)

**Branch**: `feat/001-project-boilerplate` | **Date**: 2026-12-05 | **Spec**: [spec.md](./spec.md)

**Input**: `specs/001-project-boilerplate/spec.md` (aprovado pelo humano)

## Summary

Monorepo pnpm com duas aplicações (`apps/web`, React; `apps/backend`, NestJS) e uma pasta de
infraestrutura (`infra`). O ambiente é um docker-compose com quatro partes (`web`, `backend`,
`evolution`, `postgres`), com uma única porta publicada em loopback. O backend é o único que opera a
Evolution API (2.3.8) e recebe dela avisos autenticados, guardando apenas tipo, horário e contagem.
Como a Evolution imprime conteúdo de mensagens em log sem opção para desligar, sua saída passa por um
filtro de falha fechada ([research R4](./research.md)).

## Technical Context

**Language/Version**: TypeScript 6.0.3; Node `>=24.4.0 <25`

**Primary Dependencies**: NestJS 12.6.3, React 19.3.1, Vite 8.4.1, Evolution API 2.3.8

**Storage**: PostgreSQL 17.12 (somente Evolution); volume de arquivos (chaves de sessão); arquivo
JSON (contagem de avisos do backend)

**Testing**: Vitest 5.1.2 (`web`, `backend`); `node --test` (`infra`)

**Target Platform**: Docker Engine >= 28 e Compose >= 2.38 em macOS ou Linux (amd64/arm64)

**Project Type**: aplicação web em monorepo

**Performance Goals**: SC-001 (15 min), SC-003 (2 min), SC-010 (30 s), SC-013 (10 s)

**Constraints**: nenhum dado pessoal ou segredo em log; uma porta em loopback; pipeline só local

**Scale/Scope**: um operador, um número, uma máquina

**Máquina de referência para as metas de tempo**: 4 CPUs e 4 GB de memória para o Docker, 5 GB de
disco livre, internet de 50 Mbps ou mais. Pré-requisitos: Git, Node 24, pnpm 12.8.1, Docker.

## Constitution Check

| Princípio | Situação | Como é atendido |
|---|---|---|
| I. Segredos Protegidos | PASS | só em `.env` ignorado; exemplo fictício; injeção em execução; nada no build ou bundle; chave da Evolution só no backend e na própria Evolution; sem log |
| II. Privacidade das Mensagens | PASS | filtro de saída; PostgreSQL e nginx restritos; backend descarta `data`; sessão e avisos exigem operador; `/api/health` não expõe dados |
| III. Fronteiras | PASS | tabela de comunicação abaixo; redes separadas; webhook autenticado e validado; uma porta justificada |
| IV. Testes | PASS | todo comportamento com teste antes; infraestrutura com comando e resultado esperado; sem WhatsApp, IA ou segredo real |
| V. Ambiente Reproduzível | PASS | lockfile; versões explícitas; Node 24 local, build e contêineres; um comando |
| VI. Simplicidade | PASS | sem Redis, sem banco no backend, sem pacote compartilhado, sem libs de UI, estado, rotas, ORM ou configuração |

Reavaliado após o desenho (Phase 1): sem violações.

## Desenho macro

### Partes

| Parte | Imagem | Responsabilidade | Porta interna | Redes | Volumes |
|---|---|---|---|---|---|
| `web` | build: `node:24.23.0-alpine3.24` → `nginx:1.30.8-alpine` | entrega a interface e repassa `/api/` | 8080 | `edge` | - |
| `backend` | build: `node:24.23.0-alpine3.24` | estado, acesso de operador, sessão, avisos | 3000 | `edge`, `integration` | `backend_data` → `/data` |
| `evolution` | build: derivada de `evoapicloud/evolution-api:v2.3.8@sha256:b2712c06...` | integração de WhatsApp | 8080 | `integration`, `data` | `evolution_instances` → `/evolution/instances` |
| `postgres` | `postgres:17.12-alpine3.24` | persistência da Evolution | 5432 | `data` (`internal`) | `postgres_data` |

Nome do projeto compose fixo: `whatsapp-agent`. Todas com `restart: unless-stopped`.

### Comunicações permitidas

| Quem inicia → destino | Finalidade | Protocolo | Autenticação |
|---|---|---|---|
| navegador → `web` | obter interface; chamar `/api/` | HTTP em loopback | nenhuma para a interface |
| `web` → `backend` | repasse de `/api/` | HTTP, rede `edge` | a do navegador: cookie de operador nas rotas protegidas; `/api/health` e login são públicos |
| `backend` → `evolution` | estado, pareamento, desconexão | HTTP, rede `integration` | cabeçalho `apikey` |
| `evolution` → `backend` | avisos | HTTP POST, rede `integration` | cabeçalho `x-webhook-secret` |
| `evolution` → `postgres` | persistência | PostgreSQL, rede `data` | usuário e senha |
| `evolution` → WhatsApp (externo) | manter sessão e receber avisos | TLS/WebSocket | credenciais da sessão |
| `evolution` → `web.whatsapp.com` e GitHub (externo) | descobrir a versão do protocolo; **sem dados de mensagem** | HTTPS | nenhuma |

### Comunicações proibidas

Navegador ou `web` → `evolution` ou `postgres` (sem rede em comum); `backend` → `postgres`; host →
`backend`, `evolution`, `postgres`; host ou navegador → rota de webhook (`web` só repassa `/api/`);
qualquer parte → telemetria, relatório de erros, IA ou outro serviço externo.

Detalhes: [http-api](./contracts/http-api.md), [evolution](./contracts/evolution.md),
[log-guard](./contracts/log-guard.md), [environment](./contracts/environment.md).

### Saúde e disponibilidade (critério único)

Uma parte está **saudável** quando `docker compose ps` a mostra como `healthy`, segundo:

| Parte | Verificação (intervalo 5 s, timeout 5 s) | start_period |
|---|---|---|
| `postgres` | `pg_isready -h 127.0.0.1` sai com 0 | 30 s |
| `evolution` | `GET 127.0.0.1:8080/instance/fetchInstances` autenticado → 200 (`infra/evolution/healthcheck.mjs`) | 120 s |
| `backend` | `GET 127.0.0.1:3000/health/live` → 200 | 30 s |
| `web` | `GET 127.0.0.1:8080/` → 200 | 30 s |

`retries: 5`. **Ambiente saudável** = as quatro partes `healthy`. Saúde de uma parte não inclui as
demais (exceto `evolution`, que exige o próprio banco).

**Disponível** (o que a página mostra) segue `/api/health`: backend disponível = resposta válida em
até 5 s; integração `available` / `unauthenticated` / `unavailable` conforme
[http-api](./contracts/http-api.md). Número pareado não faz parte de saúde nem disponibilidade.

### Ordem de construção e inicialização

1. Build das imagens `web`, `backend`, `evolution` (qualquer falha interrompe a subida).
2. `postgres` até `healthy`.
3. `evolution` (migrações no arranque) após `postgres` saudável; `backend` em paralelo, sem depender
   da Evolution.
4. `web` após `backend` saudável.

`backend` não guarda estado da integração: cada consulta é feita na hora, o que cobre queda e retorno.
nginx usa o resolvedor do Docker (`127.0.0.11`) com destino em variável, para sobreviver à recriação
ou parada do backend.

## Build e modos

| | Execução construída (`env:up`) | Desenvolvimento (`env:dev`) |
|---|---|---|
| Arquivos | `compose.yaml` | `compose.yaml` + `compose.dev.yaml` |
| `web` | estáticos no nginx | Vite com HMR em 8080, mesmo proxy `/api` |
| `backend` | `node dist/main.js`, só dependências de produção, usuário `node` | `tsc --watch` + `node --watch` |
| Mudança de código | só após novo `env:up` | `develop.watch` sincroniza; vale sozinha |
| Mudança de manifesto ou lockfile | novo `env:up` | watch reconstrói a imagem; antes, atualizar o lockfile com `pnpm install` |
| Mudança em `infra`, compose ou `.env` | novo `env:up` | reiniciar `env:dev` |
| Terminal | retorna quando saudável | fica anexado; `env:ps` em outro terminal |
| Efeito colateral | - | reinício do backend exige novo login |

Portas, redes, autenticação, filtro de log e volumes são idênticos nos dois modos.
Dockerfiles multiestágio com contexto na raiz, estágios `dev`, `build` e `runtime`; pnpm 12.8.1
instalado nos estágios; `pnpm install --frozen-lockfile`. Nenhum `ARG`/`ENV` com segredo.
`.dockerignore` exclui `.env*`, `.git`, `.worktrees`, `node_modules`, `dist`, `specs`, `.specify`,
`.claude`, `.ai-memory`, `.ia-memory`.

## Pipeline (somente local)

`pnpm install --frozen-lockfile` → `pnpm lint` → `pnpm test` → `pnpm build` → `pnpm env:up`.
Atalho: `pnpm run pipeline`. O `run` é obrigatório: `pipeline` é também um comando nativo do pnpm
12.8.1 ([research R14](./research.md)). Os demais scripts da raiz não colidem. Cada etapa interrompe a
sequência em caso de falha; `pnpm -r` identifica o pacote. Antes do PR: `pnpm run pipeline` mais
`check:env` e `check:secrets`.

## Dependências novas e justificativa

| Dependência / serviço | Requisito |
|---|---|
| `evolution` + `postgres` | FR-012 (banco é exigido pela Evolution) |
| `@nestjs/common`, `core`, `platform-express`, `reflect-metadata`, `rxjs` | constitution (NestJS); FR-010, FR-024, FR-025 |
| `react`, `react-dom`, `vite`, `@vitejs/plugin-react` | constitution (React); FR-011, FR-020 |
| nginx | FR-008, FR-013 (entregar a interface e repassar `/api`) |
| `typescript`; `@types/node` (backend e web), `@types/express` (somente `import type`), `@types/supertest`, `@types/react`, `@types/react-dom` | build (FR-016) |
| `vite` nas devDependencies do `backend` | par exigido por `vitest` e usado pelo `unplugin-swc` nos testes (FR-018) |
| `vitest`, `unplugin-swc`, `@swc/core`, `@nestjs/testing`, `supertest`, `happy-dom`, `@testing-library/react`, `@testing-library/dom` | FR-018 |
| `eslint`, `@eslint/js`, `typescript-eslint`, `globals` | FR-016 (estilo) |

Versões exatas em [research R12](./research.md). Dependência fora desta lista exige volta ao plan.
Cookie, configuração e validação usam recursos do Node, sem bibliotecas.

## Reservado a histórias futuras (FR-022)

Fixado aqui só o necessário: divisão em `apps/web` e `apps/backend`, contratos acima, ferramentas de
build, teste e lint. `src/` fica **plano**, sem convenção de camadas ou pastas. Não decidido: libs de
UI, estilo, estado, rotas e dados na web; módulos, camadas, ORM, banco do backend, validação, logger,
proxies e padrões internos do backend; autenticação de usuários; CI remoto.

## Project Structure

### Documentation (this feature)

```text
specs/001-project-boilerplate/
├── spec.md, plan.md, research.md, data-model.md, quickstart.md, tasks.md
├── contracts/   # http-api, evolution, log-guard, environment
└── checklists/
```

### Source Code (repository root)

```text
package.json  pnpm-workspace.yaml  pnpm-lock.yaml  .nvmrc  tsconfig.base.json  eslint.config.mjs
.gitignore  .dockerignore  .env.example  compose.yaml  compose.dev.yaml  README.md
docs/
├── architecture.md
└── whatsapp-pairing.md
apps/
├── backend/   package.json  tsconfig*.json  vitest.config.ts  Dockerfile  src/  test/
└── web/       package.json  tsconfig.json  vite.config.ts  index.html  nginx.conf.template  Dockerfile  src/  test/
infra/
├── package.json
├── evolution/   Dockerfile  log-guard.mjs  healthcheck.mjs
├── scripts/     env.mjs  preflight.mjs  check-env.mjs  check-secrets.mjs  check-retention.mjs
└── test/        *.test.mjs
```

**Structure Decision**: `pnpm-workspace.yaml` com `apps/*` e `infra`; `engineStrict: true`,
`verifyDepsBeforeRun: false` (os comandos `env:*` não podem exigir instalação), `savePrefix: ''`,
`allowBuilds` restrito ao necessário (`@swc/core`).

## Riscos

| Risco | Tratamento |
|---|---|
| Evolution imprime conteúdo em log | filtro de falha fechada; teste sintético; conferência no roteiro |
| Atualizar a Evolution muda logs ou persistência | versão por digest; atualização exige repetir research R3, R4 e R8 |
| Chaves de sessão contêm identificadores de contatos e ficam sem cifra | volume local, apagado por `env:clean`, documentado |
| Protocolo não oficial: pareamento pode falhar ou número ser restringido | número de teste; roteiro manual; aviso na documentação |
| `docker compose config` e `docker inspect` mostram segredos na própria máquina | documentação não os recomenda e alerta para não compartilhar a saída |
| Node local 24.4.0 antigo na linha 24 | faixa aceita; documentação recomenda o 24 mais recente |

## Complexity Tracking

Sem violações da constitution.
