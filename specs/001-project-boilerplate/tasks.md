---
description: "Tarefas da feature 001-project-boilerplate"
---

# Tasks: Base do Projeto (Boilerplate)

**Input**: `specs/001-project-boilerplate/` (spec, plan, research, data-model, contracts, quickstart)

**Tests**: obrigatórios (constitution IV). Escrever o teste antes, ver falhar, implementar. Tarefas de
configuração têm "Verificar:" com resultado esperado.

## Regras de execução

- Depois da T001, tudo acontece em `.worktrees/001-project-boilerplate`; caminhos abaixo são
  relativos a essa pasta. Nenhum commit na `main`. Sem push.
- Versões exatas: [research R12](./research.md). Dependência fora do plan → parar e reportar.
- `src/` plano em `apps/*`, sem camadas ou subpastas (FR-022).
- Somente dados sintéticos e segredos fictícios. O `.env` do worktree é criado a partir de
  `.env.example` com valores aleatórios; não ler outros arquivos `.env`.
- O hook do projeto bloqueia comandos de terminal que contenham execução indireta de shell: criar
  arquivos com a ferramenta de escrita e usar healthchecks e verificações sem shell indireto. Se o
  hook bloquear algo, não contornar; reportar.
- `evolution` só pode ser executada pelo compose do projeto depois de T009 e T011 (filtro de log).

## Phase 1: Setup

- [X] T001 Levar `.specify/memory/constitution.md` e `specs/` da `main` (não commitados) para o worktree e commitá-los lá. Na raiz do repositório: conferir `git log -1 --format=%h` = `70cfce3` e que `.gitignore` contém `.worktrees/` (acrescentar no worktree se faltar); `git stash push --include-untracked -m 001-artefatos -- .specify/memory/constitution.md specs`; `git worktree add .worktrees/001-project-boilerplate -b feat/001-project-boilerplate` (se já existir, reutilizar); dentro do worktree `git stash pop`, `git add .specify specs` e commit. Verificar: `git status --porcelain` na raiz vazio; `git log main..HEAD --oneline` no worktree com 1 commit; a constitution commitada começa em `# WhatsApp Agent Constitution` (sem "Sync Impact Report"). Se o `stash pop` falhar, não descartar o stash; reportar. `.specify/feature.json` é ignorado pelo git (`.specify/.gitignore`): não vai no commit; no worktree, usar `SPECIFY_FEATURE_DIRECTORY=specs/001-project-boilerplate` nos comandos do Spec Kit
- [X] T002 Completar `.gitignore` com `.env`, `.env.*`, `!.env.example`, `node_modules/`, `dist/`, `coverage/`, `*.tsbuildinfo`, mantendo `.worktrees/`; criar `.dockerignore` excluindo `.env*`, `.git`, `.worktrees`, `node_modules`, `**/node_modules`, `**/dist`, `specs`, `.specify`, `.claude`, `.ai-memory`, `.ia-memory`. Verificar: `git check-ignore .env .env.local apps/backend/dist/x` lista os três; `git check-ignore .env.example` não lista
- [X] T003 Criar `package.json` raiz (`private`, `packageManager: pnpm@12.8.1`, `engines.node: ">=24.4.0 <25"`, scripts `lint`, `test`, `build`, `verify` = lint, test, build nessa ordem), `pnpm-workspace.yaml` (`apps/*`, `infra`, `engineStrict: true`, `verifyDepsBeforeRun: false`, `savePrefix: ''`, `allowBuilds` só `@swc/core`), `.nvmrc` (`24`), `tsconfig.base.json` (strict) e `eslint.config.mjs` (flat, `@eslint/js` + `typescript-eslint`, cobre `apps/*` e `infra`). Verificar em T007
- [X] T004 [P] Criar `apps/backend/package.json` (`@whatsapp-agent/backend`, `type: module`, scripts `build`, `test`, `lint`, `dev`), `apps/backend/tsconfig.json`, `apps/backend/tsconfig.build.json` (decorators com metadata, saída `dist/`) e `apps/backend/vitest.config.ts` (`unplugin-swc`, `passWithNoTests: false`). O script `dev` usa só `tsc --watch` e `node --watch`. Verificar em T017
- [X] T005 [P] Criar `apps/web/package.json` (`@whatsapp-agent/web`, scripts `build` com checagem de tipos + `vite build`, `test`, `lint`, `dev`), `apps/web/tsconfig.json` e `apps/web/vite.config.ts` (plugin React, Vitest com `happy-dom`, `server.host`, porta 8080, proxy somente de `^/api/` para `http://backend:3000`). Verificar em T019
- [X] T006 [P] Criar `infra/package.json` (`@whatsapp-agent/infra`; `test` = `node --test "test/**/*.test.mjs"`; `lint`; `build` = `node --check` de cada `.mjs` de `evolution/` e `scripts/`) e `infra/test/versions.test.mjs`: falha se algum `FROM` ou `image:` estiver sem tag ou com `latest`; se a major do Node divergir de 24 entre `.nvmrc`, `engines` e Dockerfiles; se a versão do pnpm divergir entre `packageManager` e Dockerfiles. Cobrir as funções com entradas sintéticas inválidas
- [X] T007 Instalar com `pnpm install` e versionar `pnpm-lock.yaml`, com as dependências exatas de research R12 em cada `package.json`. Verificar: `pnpm install --frozen-lockfile` sai 0; nenhuma versão com `^` ou `~` nos `package.json` (lint, testes e build das aplicações são cobrados a partir de T017 e T019, quando há código)

## Phase 2: Foundational (bloqueia as histórias)

- [X] T008 Escrever `infra/test/log-guard.test.mjs` conforme `contracts/log-guard.md`: filho sintético (script gerado no teste, comando injetável) escreve em stdout e stderr objetos multilinha, blocos de texto como QR, números, linha de 5 MB sem quebra e sentinelas, inclusive imitando linhas reconhecidas e as do filtro. Esperado: toda linha da saída casa com o vocabulário fechado; nenhum sentinela; contadores corretos; `SIGTERM` repassado; código de saída propagado
- [X] T009 Implementar `infra/evolution/log-guard.mjs` (sem dependências) até T008 passar. Nenhum byte do filho é repassado, nem como grupo capturado
- [X] T010 [P] Escrever `infra/test/healthcheck.test.mjs` (servidor falso: 200 → saída 0; 401, 500, recusa e timeout → 1; nada impresso) e implementar `infra/evolution/healthcheck.mjs`: `GET http://127.0.0.1:8080/instance/fetchInstances` com `apikey` = `AUTHENTICATION_API_KEY`, timeout 4 s
- [X] T011 Criar `infra/evolution/Dockerfile`: `FROM evoapicloud/evolution-api:v2.3.8@sha256:b2712c06caf333c7a7ade3bbbdd25f70c32abb74537ec75f786c24c99675deb3`, copiar `log-guard.mjs` e `healthcheck.mjs` para `/guard/`, `ENTRYPOINT ["node","/guard/log-guard.mjs"]`, sem `CMD`. Verificar: `docker build -f infra/evolution/Dockerfile .` sai 0; `docker image inspect` mostra esse entrypoint
- [X] T012 Escrever `infra/test/preflight.test.mjs` conforme `contracts/environment.md`: ausente, vazio, prefixo `CHANGE_ME`, `$` no valor, `POSTGRES_PASSWORD` fora de `A-Z a-z 0-9 _ -`, `WEB_PORT` fora de 1024-65535 → saída diferente de 0, todos os nomes listados, nenhum valor impresso; variável do shell prevalece; `.env` inexistente; em `.env.example` todo item tem comentário com descrição e "obrigatório" ou "opcional" e todo segredo começa com `CHANGE_ME`
- [X] T013 Criar `.env.example` (itens, exemplos e regras de `contracts/environment.md`, indicando quais trocar) e `infra/scripts/preflight.mjs` (`node:util` `parseEnv`) até T012 passar
- [X] T014 [P] Escrever `apps/backend/test/config.test.ts` e implementar `apps/backend/src/config.ts`: exige `OPERATOR_SECRET`, `EVOLUTION_API_KEY`, `WEBHOOK_SECRET`, `EVOLUTION_BASE_URL`; ausente, vazio ou segredo com prefixo `CHANGE_ME` → erro que nomeia todos os itens sem valores; `DATA_DIR` padrão `/data`
- [X] T015 [P] Escrever `apps/backend/test/safe-errors.test.ts` (JSON malformado contendo sentinela, corpo grande demais e exceção com sentinela na mensagem → resposta `{"error":{"code":...}}` e nada do sentinela em stdout/stderr) e implementar `apps/backend/src/safe-exception.filter.ts` e `apps/backend/src/log.ts` (somente mensagens constantes)

## Phase 3: US1 - Subir o ambiente a partir de um clone limpo (P1, MVP)

**Teste independente**: quickstart seção 1.

- [X] T016 [US1] Escrever `apps/backend/test/live.test.ts`: `GET /health/live` → `200 {"status":"ok"}` sem consultar a Evolution; aplicação não inicia com configuração inválida
- [X] T017 [US1] Implementar `apps/backend/src/main.ts`, `apps/backend/src/app.ts` (fábrica testável), `apps/backend/src/app.module.ts` e `apps/backend/src/health.controller.ts` (porta 3000, sem CORS, filtro de T015, encerra com `SIGTERM`). Verificar: `pnpm --filter @whatsapp-agent/backend test` e `build` saem 0
- [X] T018 [US1] Escrever `apps/web/test/app.test.tsx`: a página inicial é exibida com o título do projeto
- [X] T019 [US1] Implementar `apps/web/index.html`, `apps/web/src/main.tsx`, `apps/web/src/App.tsx` até T018 passar. Verificar: `pnpm --filter @whatsapp-agent/web build` gera `apps/web/dist/index.html`
- [X] T020 [P] [US1] Criar `apps/backend/Dockerfile` (contexto na raiz; estágios `dev`, `build`, `runtime` em `node:24.23.0-alpine3.24`; `npm install -g pnpm@12.8.1`; `pnpm install --frozen-lockfile` filtrado; runtime só com dependências de produção, usuário `node`, `/data` pertencente a `node`; sem `ARG`/`ENV` de segredo). Verificar: `docker build -f apps/backend/Dockerfile --target runtime .` sai 0
- [X] T021 [P] [US1] Criar `apps/web/Dockerfile` (estágios `dev`, `build`, `runtime` `nginx:1.30.8-alpine`) e `apps/web/nginx.conf.template`: escuta 8080; `access_log off`; serve estáticos; repassa **somente** `/api/` com `resolver 127.0.0.11` e destino em variável para `backend:3000`, connect 3 s, read 30 s. Verificar: `docker build -f apps/web/Dockerfile --target runtime .` sai 0
- [X] T022 [US1] Escrever `infra/test/env.test.mjs`: `env.mjs` mapeia `up`, `dev`, `ps`, `logs [serviço]`, `down`, `clean` para os comandos de `contracts/environment.md` (executor injetável); `up`/`dev` não chamam Docker se o preflight falhar; falha do `up` propaga o código e mostra `ps`
- [X] T023 [US1] Implementar `infra/scripts/env.mjs` e os scripts raiz `env:up`, `env:dev`, `env:ps`, `env:logs`, `env:down`, `env:clean` e `pipeline` em `package.json` (funcionam sem `node_modules`) até T022 passar. O script `pipeline` é invocado como `pnpm run pipeline` (research R14)
- [X] T024 [US1] Criar `compose.yaml` (`name: whatsapp-agent`) conforme plan "Desenho macro" e "Saúde": serviços `web`, `backend`, `evolution`, `postgres`; redes `edge`, `integration`, `data` (`internal: true`); volumes `postgres_data`, `evolution_instances`, `backend_data`; única porta `127.0.0.1:${WEB_PORT:-8080}:8080`; obrigatórios com `${NOME:?defina NOME no .env}`; healthchecks no formato `CMD`; `depends_on` com `service_healthy`; `restart: unless-stopped`; PostgreSQL com os cinco parâmetros de research R4; `evolution` com **todas** as chaves explícitas: `SERVER_PORT=8080`, `SERVER_DISABLE_MANAGER=true`, `SERVER_DISABLE_DOCS=true`, `AUTHENTICATION_API_KEY`, `AUTHENTICATION_EXPOSE_IN_FETCH_INSTANCES=false`, `DATABASE_PROVIDER=postgresql`, `DATABASE_CONNECTION_URI`, as chaves `DATABASE_SAVE_*` de research R3, `CACHE_REDIS_ENABLED=false`, `CACHE_LOCAL_ENABLED=true`, `TELEMETRY_ENABLED=false`, `SENTRY_DSN=` vazio, `PROMETHEUS_METRICS=false`, `WEBHOOK_GLOBAL_ENABLED=false`, `WEBHOOK_EVENTS_ERRORS=false`, `WEBHOOK_RETRY_MAX_ATTEMPTS=3`, `RABBITMQ_ENABLED`, `SQS_ENABLED`, `KAFKA_ENABLED`, `NATS_ENABLED`, `PUSHER_ENABLED`, `WEBSOCKET_ENABLED`, `S3_ENABLED`, `CHATWOOT_ENABLED`, `TYPEBOT_ENABLED`, `OPENAI_ENABLED`, `DIFY_ENABLED`, `N8N_ENABLED`, `EVOAI_ENABLED`, `FLOWISE_ENABLED` = `false`, `DEL_INSTANCE=false`, `LOG_LEVEL=ERROR,WARN`, `LOG_COLOR=false`, `LOG_BAILEYS=fatal`, `CHECKPOINT_DISABLE=1`, `PRISMA_HIDE_UPDATE_MESSAGE=1`, `NPM_CONFIG_UPDATE_NOTIFIER=false`. Verificar: `docker compose --env-file .env.example config --quiet` sai 0; sem `OPERATOR_SECRET` a mensagem cita o nome
- [X] T025 [US1] Escrever `infra/test/check-env.test.mjs` e implementar `infra/scripts/check-env.mjs` + script `check:env`: sobre `docker compose --env-file .env.example config --format json` (modo construído e, quando existir `compose.dev.yaml`, também dev) reprova porta além de `web` em `127.0.0.1`, imagem sem versão, rede ou volume fora do plan, `web` em rede com `evolution`/`postgres`, chave de retenção ou telemetria diferente de research R3/R8. Verificar: `pnpm check:env` sai 0
- [X] T026 [US1] Executar e comprovar quickstart seção 1 com o `.env` fictício: `pnpm env:up` com quatro partes `healthy` e página aberta; item ausente e valor de exemplo citam o nome; `env:down`/`env:up` preserva; `env:clean` zera; porta ocupada citada e resolvida por `WEB_PORT`; erro de build proposital faz `env:up` falhar citando a parte. Confirmar que `pnpm env:logs evolution` mostra só linhas `evolution-guard:` (ajustar `compose.yaml` se algo divergir; mudança de desenho volta ao Tech Lead)

## Phase 4: US2 - Confirmar que as partes estão conectadas (P2)

**Teste independente**: quickstart seção 2, sem conta de WhatsApp.

- [X] T027 [US2] Escrever `apps/backend/test/fake-evolution.ts` (servidor HTTP falso reutilizável, rotas de `contracts/evolution.md`) e `apps/backend/test/api-health.test.ts`: `GET /api/health` sem autenticação retorna exatamente `backend` e `whatsappIntegration`; 2xx → `available`; 401/403 → `unauthenticated`; recusa, timeout de 3 s ou 500 → `unavailable`; recupera sem reiniciar; chave e URL interna ausentes de resposta e saída
- [X] T028 [US2] Implementar `apps/backend/src/evolution-client.ts` (verificação de disponibilidade com `fetch` e `AbortSignal.timeout`, corpo descartado) e a rota `GET /api/health` em `apps/backend/src/health.controller.ts`, com `Cache-Control: no-store`
- [X] T029 [US2] Escrever `apps/web/test/status.test.tsx`: mostra os dois estados; integração indisponível e não autenticada; fetch falho, timeout de 5 s, status não 200 ou corpo inválido → "backend indisponível" e integração "desconhecida"; atualiza a cada 10 s; todas as chamadas usam caminhos relativos `/api/`
- [X] T030 [US2] Implementar `apps/web/src/api.ts` e `apps/web/src/StatusPanel.tsx`, usados em `apps/web/src/App.tsx`, até T029 passar
- [X] T031 [US2] Executar quickstart seção 2 (parar e voltar `evolution` e `backend`; credencial errada só no `backend`) e confirmar que chave não aparece em página, resposta ou logs

## Phase 5: US3 - Parear um número real e comprovar avisos (P2)

**Teste independente**: testes sintéticos e roteiro `docs/whatsapp-pairing.md`.

- [X] T032 [US3] Escrever `apps/backend/test/operator.test.ts`: segredo correto → `204` e cookie `operator_session` com `HttpOnly`, `SameSite=Strict`, `Path=/api`, `Max-Age=28800`; errado/ausente → `401 INVALID_CREDENTIALS`; todas as rotas protegidas de `contracts/http-api.md` sem cookie, com token forjado ou expirado → `401 UNAUTHORIZED` sem chamar a Evolution; `POST`/`DELETE` sem `x-requested-with: whatsapp-agent` → `403`; logout invalida; segredo e token ausentes da saída
- [X] T033 [US3] Implementar `apps/backend/src/operator.ts` (token de 32 bytes em memória, 8 h, comparação com `timingSafeEqual` sobre hashes), `apps/backend/src/operator.guard.ts` e `apps/backend/src/operator.controller.ts` até a parte de acesso de T032 passar
- [X] T034 [P] [US3] Escrever `apps/backend/test/notices-store.test.ts`: formato de data-model ("Chaves de `types` pertencem ao conjunto fechado `messages.upsert`, `connection.update`, `other`. Nenhum texto vindo do aviso é gravado"; "Escrita atômica (arquivo temporário + rename), serializada. Arquivo ausente ou corrompido → zerado, sem registrar o conteúdo em log"); preserva após recriar o armazenamento; 100 registros concorrentes sem perda
- [X] T035 [US3] Implementar `apps/backend/src/notices-store.ts` até T034 passar
- [X] T036 [US3] Escrever `apps/backend/test/webhook.test.ts`: segredo ausente/errado → `401`; "`event` string `^[a-z]+([._-][a-z]+)*$` (máx. 64); `instance` == `\"operator\"`; `data` objeto ou array; `date_time` string; senão `400`"; acima de 5 MB → `413`; rejeitados não contam; tipo desconhecido válido conta em `other`; `GET /api/whatsapp/notices` autenticado traz tipo, horário e quantidade; sentinelas em `data`, `sender`, `apikey` ausentes de respostas, saída e `notices.json`
- [X] T037 [US3] Implementar `apps/backend/src/webhook.controller.ts` (`POST /webhooks/evolution`, limite de corpo 5 MB nesta rota) e `apps/backend/src/notices.controller.ts` até T036 passar
- [X] T038 [US3] Escrever `apps/backend/test/session.test.ts` com a Evolution falsa: mapeamento de estados de data-model; criação com o corpo exato de `contracts/evolution.md`; `connected` → `409 SESSION_ALREADY_CONNECTED` sem chamada que altere; QR vigente e novo após expirar; `close` com sessão restaurável; `close` sem QR responde `qrCode: null` sem nenhum `delete`; chamadas simultâneas criam uma só vez; `DELETE` faz logout e delete tolerando `400`/`404`; integração fora → `503`; QR só em resposta autenticada, com `no-store`, nunca na saída
- [X] T039 [US3] Implementar as operações de sessão em `apps/backend/src/evolution-client.ts` (timeouts de `contracts/evolution.md`) até as expectativas de cliente de T038 passarem
- [X] T040 [US3] Implementar `apps/backend/src/whatsapp.controller.ts` (estado, pareamento serializado, desconexão) protegido pelo guard, até T032 e T038 passarem
- [X] T041 [US3] Escrever `apps/web/test/operator.test.tsx`: campo `type=password`; erro de acesso sem detalhes; segredo nunca em storage, URL ou console; autenticado mostra estado (3 s), parear, imagem do QR renovada a cada 5 s enquanto `connecting`, desconectar, avisos (tipo, horário, quantidade; 5 s), sair; `401` volta ao login; envia `x-requested-with`
- [X] T042 [US3] Implementar `apps/web/src/OperatorPanel.tsx` e as chamadas em `apps/web/src/api.ts` até T041 passar
- [X] T043 [P] [US3] Escrever `infra/test/check-secrets.test.mjs` e implementar `infra/scripts/check-secrets.mjs` + script `check:secrets`: procura os valores de `OPERATOR_SECRET`, `EVOLUTION_API_KEY`, `WEBHOOK_SECRET`, `POSTGRES_PASSWORD` e trechos `data:image/png;base64` em `docker compose logs`, e os segredos nos arquivos servidos por `web`; procura também arquivos `.env*` em `/app` no `backend` e no diretório servido por `web`; informa só nome e local, nunca o valor; sai diferente de 0 se achar
- [X] T044 [P] [US3] Escrever `infra/test/check-retention.test.mjs` e implementar `infra/scripts/check-retention.mjs` + script `check:retention`: via `docker compose exec -T postgres psql`, exige zero linhas em `Message`, `MessageUpdate`, `Media`, `Contact`, `Chat`, `Label`, `IsOnWhatsapp`; valida `notices.json` contra o formato de data-model; imprime só contagens
- [X] T045 [P] [US3] Escrever `docs/whatsapp-pairing.md`: roteiro de quickstart seção 5 com resultados esperados; aviso de que mensagens reais passam pelo ambiente; risco de restrição do número; o que é retido (research R3, inclusive identificadores nas chaves de sessão, sem cifra); única comunicação externa com mensagens (WhatsApp) e consulta de versão; desconectar antes de `env:clean` ou remover o dispositivo no celular; evidência somente passa/falha
- [X] T046 [US3] Com o ambiente no ar e sem ler QR: login, parear (QR exibido), desconectar; quickstart seção 4 passos 2 a 4; `pnpm check:secrets`, `pnpm check:retention` e conferência de que os logs da `evolution` são só do filtro; provocar via `psql` um erro de chave duplicada com valor sentinela e confirmar que o valor não aparece nos logs do `postgres`; `curl --path-as-is` em `/api/../webhooks/evolution` não aceita aviso
- [ ] T047 [US3] (HUMANO, adiada para `docs/validacao-final.md`) Executar com número real o roteiro de `docs/whatsapp-pairing.md` (SC-009, SC-010, SC-012; cenários 5, 6, 8, 9 e 10 da US3) e registrar passa/falha no PR. O Dev não executa nem marca esta tarefa

## Phase 6: US4 - Instalar, construir e verificar com comandos únicos (P2)

**Teste independente**: quickstart seção 3.

- [X] T048 [US4] Escrever `infra/test/root-scripts.test.mjs`: scripts de `contracts/environment.md` existem; `verify` e `pipeline` na ordem do plan; `lint`, `test`, `build` cobrem os três pacotes; nenhum workflow de CI remoto. Ajustar `package.json` até passar
- [X] T049 [US4] Criar `compose.dev.yaml`: estágios `dev` de `web` e `backend`, `develop.watch` com `sync` de `src/` (e `index.html`) e `rebuild` para `package.json` e `pnpm-lock.yaml`; healthchecks equivalentes; sem portas, redes ou variáveis de segurança novas. Ajustar Dockerfiles se preciso. Verificar: `pnpm check:env` aprova os dois modos
- [X] T050 [US4] Comprovar US4 cenários 6 e 7 e SC-002/SC-013: `pnpm env:dev` sobe com 1 comando, mudança em web e backend vale em até 10 s; em `env:up` nada muda sem novo comando. Reverter as mudanças de teste
- [X] T051 [US4] Comprovar quickstart seção 3 passos 1 a 4 e 7: falha proposital de teste, build e lint em cada um dos três pacotes detectada (em `infra`, build = erro de sintaxe); testes sem `.env` e sem Docker; Node 22 em contêiner rejeitado citando a faixa; lockfile desatualizado reprova; `pnpm run pipeline` completa. Reverter tudo

## Phase 7: US5 - Entender o desenho macro (P3)

**Teste independente**: quickstart seção 4 e leitura por quem não participou.

- [X] T052 [US5] Escrever `infra/test/docs.test.mjs`: todo item de `.env.example` e todo script `env:*`, `check:*`, `install`, `lint`, `test`, `build`, `pipeline` aparecem em `README.md`; `pipeline` aparece como `pnpm run pipeline`, e a forma sem `run` não ocorre em `README.md` nem em `docs/`; os quatro serviços, a porta publicada e cada linha da tabela de comunicações aparecem em `docs/architecture.md`
- [X] T053 [P] [US5] Escrever `docs/architecture.md` a partir do plan: partes e responsabilidades, comunicações permitidas (quem inicia, finalidade, autenticação) e proibidas, portas e motivo, saúde e disponibilidade, ordem de build e inicialização, modos, retenção, filtro de log e seu custo, o que fica reservado a histórias futuras
- [X] T054 [P] [US5] Escrever `README.md`: pré-requisitos com versões (inclusive máquina de referência e recomendação do Node 24 mais recente), passos do clone ao ambiente saudável, geração de segredos, todos os comandos (`pnpm run pipeline`, explicando que o `run` é obrigatório porque `pipeline` também é comando nativo do pnpm), dependência alterada em dev, porta ocupada, alteração de `WEBHOOK_SECRET`/`POSTGRES_PASSWORD`, alerta sobre `docker compose config`, links para `docs/`. Verificar: T052 passa
- [X] T055 [US5] Comprovar US5 cenários 4 e 5 e SC-008: portas abertas (`docker compose ps`) iguais às documentadas, versões explícitas, toda ligação do `compose.yaml` presente em `docs/architecture.md`

## Phase 8: Polish e gate do PR

- [X] T056 Em um clone limpo do branch em pasta temporária: cronometrar do clone ao ambiente saudável seguindo só `README.md` (SC-001, até 15 min, declarando se houve cache de imagens); subida seguinte até 2 min (SC-003); 10 ciclos `env:down`/`env:up` com 10 sucessos (SC-004); um comando por modo (SC-002). Remover a pasta ao final
- [X] T057 Gate final: `pnpm run pipeline`, `pnpm check:env`, `pnpm check:secrets`, `pnpm check:retention` e `git status` limpo, sem `.env` rastreado (`git ls-files` só `.env.example`). Registrar resultados no handoff para o corpo do PR; `pnpm env:down`

## Dependencies & Execution Order

- Phase 1 → Phase 2 → US1 → US2 → US3. US4 depende de US1 (T049-T051 completos após US3 para cobrir
  o comportamento final). US5 depende de US1 a US4. Phase 8 por último.
- T001 antes de qualquer outra. T008 → T009 → T011 → T024. T012 → T013 → T023.
- T047 é humana e não bloqueia T048 em diante.

## Parallel Opportunities

- Setup: T004, T005, T006. Foundational: T010, T014, T015.
- US1: T020, T021. US3: T034, T043, T044, T045. US5: T053, T054.

## Implementation Strategy

MVP: Phases 1 a 3 (ambiente saudável com filtro de log e uma porta). Depois US2, US3, US4, US5, cada
uma verificada pelo seu teste independente antes de seguir.

## Phase 9: Convergence

Revisão do Tech Lead, ciclo 1 (2026-12-05). Escrever o teste antes e vê-lo falhar. Depois das duas
tarefas, repetir `pnpm run pipeline`, `pnpm check:env`, `pnpm check:secrets` e `git status` limpo.

- [X] T058 [US3] Corrigir em `apps/web/src/OperatorPanel.tsx` o alerta que fica preso na tela, per US3/AC5 e contracts/http-api "Interface" (partial, MEDIUM). Reproduzido: (a) o número conecta entre duas consultas de estado, a renovação automática do QR recebe `409` e o painel mostra "Sessão: conectado" junto de "Já há um número conectado." por tempo indefinido (afeta os passos 4 e 7 de `docs/whatsapp-pairing.md`); (b) uma falha passageira na consulta de avisos deixa "Não foi possível concluir a operação." mesmo depois de as consultas voltarem a funcionar. Esperado: `409` na renovação automática não gera alerta (o estado seguinte prevalece); alerta originado de consulta periódica some quando a mesma consulta volta a ter sucesso; ao passar a "conectado" não resta alerta de pareamento; o erro de uma ação do operador (Parear, Desconectar, Sair) não é apagado por uma consulta periódica bem-sucedida no ciclo seguinte. Teste em `apps/web/test/operator.test.tsx` cobrindo os quatro comportamentos. Verificar: `pnpm --filter @whatsapp-agent/web test`, `lint` e `build` saem 0
- [X] T059 [P] Criar `infra/test/protections.test.mjs`, per Constitution IV, FR-008, FR-013 e FR-015 (partial, LOW): hoje nenhum comando de `pnpm test` ou `check:env` reprova a perda das proteções de `apps/web/nginx.conf.template` e do PostgreSQL. Exigir: `access_log off`; um único `proxy_pass`, dentro de `location /api/`, com a recusa de `$request_uri` que não comece por `/api/`; `proxy_max_temp_file_size 0`; e no `compose.yaml` os cinco parâmetros de research R4 no `command` do `postgres`. Cobrir as funções com entradas sintéticas inválidas (como em `infra/test/versions.test.mjs`). Verificar: `pnpm --filter @whatsapp-agent/infra test` sai 0 e reprova ao remover temporariamente cada proteção (reverter)
