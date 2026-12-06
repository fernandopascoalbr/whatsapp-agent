---

description: "Tarefas da feature 002-app-architecture"
---

# Tasks: Arquitetura da Aplicação

**Input**: `specs/002-app-architecture/` (spec, plan, research, data-model, contracts, quickstart)

**Tests**: obrigatórios (constitution IV). Escrever o teste antes e vê-lo falhar.

**Regras para toda tarefa**:

- Trabalhar somente no worktree do branch `feat/002-app-architecture`. Não alterar `.claude/`,
  `.specify/memory/constitution.md` nem `CLAUDE.md`.
- Dados e segredos sempre sintéticos. Nunca versionar `.env`.
- Disco (plan "Orçamento de disco"): antes de build ou download, `df -h /` com ao menos 1,5 GB livres,
  senão parar e reportar BLOQUEADO. Todo `env:*`/`check:*` manual com
  `COMPOSE_PROJECT_NAME=whatsapp-agent-002`. Nunca tocar volumes `whatsapp-agent_*` nem executar
  `docker ... prune`.
- "Verificar" indica o comando que precisa sair com código 0 ao concluir a tarefa (salvo quando a
  tarefa é só de teste, que deve falhar pelo motivo esperado).

## Format: `[ID] [P?] [Story] Description`

## Phase 1: Setup

- [X] T001 Preparar o worktree: conferir `df -h /`, `pnpm install --frozen-lockfile` e `pnpm verify` como linha de base; criar `.env` local (não versionado) a partir de `.env.example` com valores sintéticos. Verificar: `pnpm verify` e `git status --short` sem `.env`
- [X] T002 Adicionar as dependências exatas do plan em `apps/web/package.json` (`tailwindcss` 4.3.5, `@tailwindcss/vite` 4.3.5, `class-variance-authority` 0.7.1, `clsx` 2.1.1, `tailwind-merge` 3.7.1; dev `@playwright/test` 1.63.0) e `apps/backend/package.json` (`pg` 8.23.1; dev `@types/pg` 8.23.1), atualizando `pnpm-lock.yaml` (e `pnpm-workspace.yaml` somente se o pnpm exigir `allowBuilds`). Verificar: `pnpm install --frozen-lockfile && pnpm verify`

## Phase 2: Foundational (organização do código existente, sem mudar comportamento)

- [X] T003 Escrever `infra/test/boundaries.test.mjs` com as regras `B1`-`B6` (contracts/storage.md) e `W1`-`W5` (contracts/ui.md): funções sobre os `import`/`export from`/`import()` e sobre usos proibidos, cada violação nomeando arquivo e regra; casos com entradas sintéticas que violam cada regra (FR-003, SC-008) e a varredura de `apps/web/src` e `apps/backend/src`. Deve falhar na varredura. Verificar depois de T005: `pnpm --filter @whatsapp-agent/infra test`
- [X] T004 Reorganizar `apps/backend/src/` em `features/{status,operator,session,notices}`, `integrations/evolution/`, `storage/` (por ora só o armazenamento em arquivo atual) e `shared/` (config, log, safe-exception.filter, comparação de segredos), com um módulo Nest e um `index.ts` por área, `app.ts`, `app.module.ts` e `main.ts` na raiz; ajustar somente os `import` em `apps/backend/test/`. Nenhuma asserção muda (FR-002, FR-004). Verificar: `pnpm --filter @whatsapp-agent/backend test && pnpm --filter @whatsapp-agent/backend build && pnpm lint`
- [X] T005 Reorganizar `apps/web/src/` em `app/`, `features/{status,operator,session,notices}` e `shared/{api,alerts,polling}` (contracts/ui.md), dividindo `OperatorPanel.tsx` e `api.ts` e mantendo um único alerta visível pela ordem `pair`, `action`, `session`, `renewal`, `notices`; ajustar somente os `import` em `apps/web/test/`. Nenhuma asserção muda (FR-002, FR-004). Verificar: `pnpm verify`

## Phase 3: User Story 1 - Interface em inglês ou espanhol (P1)

**Goal**: toda a interface em `en` ou `es`, com troca sem perder estado.

**Independent Test**: abrir com preferência `es`, `en` e outra; trocar no meio do pareamento.

- [X] T006 [P] [US1] Escrever `apps/web/test/locale.test.tsx`: resolução (primeira entrada de `navigator.languages` com subetiqueta `en`/`es`, inclusive `es-AR`; nenhuma: `en`), preferência `whatsapp-agent.locale` válida prevalece, valor desconhecido ignorado, `localStorage` que lança não quebra e a troca vale em memória, `<html lang>` e `document.title` acompanham (FR-007, FR-008, FR-009, US1.1, US1.2); incluir `test/**/*.test.ts` no `include` de `apps/web/vite.config.ts`
- [X] T007 [P] [US1] Escrever `apps/web/test/catalog.test.ts` (regra `catalog`: chave ausente ou vazia em um idioma e parâmetros divergentes reprovam nomeando idioma e chave, com casos sintéticos) e `apps/web/test/literals.test.ts` (regra `literals` de contracts/ui.md usando a API do `typescript`, com um caso sintético por tipo de violação e a varredura de `src/`) (FR-011, SC-008, US1.7)
- [X] T008 [US1] Implementar `apps/web/src/shared/i18n/` (`messages/en.ts`, `messages/es.ts` tipado pelas chaves de `en`, resolução, provider, `format.ts` com `Intl`, `index.ts`) até T006 e `catalog` passarem; ajustar `apps/web/index.html` (`lang="en"`) e `apps/web/src/main.tsx` (FR-005, FR-006)
- [X] T009 [P] [US1] Criar `docs/glossary.md` com um termo `en` e um `es` para cada conceito exibido (no mínimo a tabela de contracts/ui.md e cada estado), conferir os dois catálogos contra ele e ligar o documento no `README.md` (FR-011, US1.8). Verificar: `pnpm --filter @whatsapp-agent/infra test`
- [X] T010 [US1] Atualizar `apps/web/test/{app,status,operator}.test.tsx` para textos em inglês (idioma fixado no teste) e acrescentar casos em `apps/web/test/language.test.tsx`: troca com um clique antes e depois do acesso, alertas já exibidos mudam, acesso, QR e campo digitado preservados, nenhuma chamada nova de login; tipos de aviso traduzidos, datas e quantidades no formato do idioma, tipo/estado/código desconhecidos viram "desconhecido" ou mensagem genérica; `409`, `503` por `error.code` de contracts/http-api.md (FR-008 a FR-010, US1.3-1.6, SC-002)
- [X] T011 [US1] Implementar em `apps/web/src/shared/api/` a leitura de `error.code` e em `apps/web/src/shared/i18n/` o seletor de idiomas; traduzir `apps/web/src/app/` e `apps/web/src/features/*`, guardando estados e alertas como chaves, até T010 e `literals` passarem. Verificar: `pnpm --filter @whatsapp-agent/web test && pnpm --filter @whatsapp-agent/web build`
- [X] T012 [US1] Escrever `apps/web/test/pseudo-locale.test.tsx` (regra `pseudo`): com catálogo de marcadores, percorrer todas as telas e estados existentes e reprovar texto visível ou anunciado que não seja marcador, dado ou exceção declarada; corrigir o que aparecer (SC-001). Verificar: `pnpm --filter @whatsapp-agent/web test`

## Phase 4: User Story 2 - Armazenamento próprio da aplicação (P1)

**Goal**: avisos no `appdb`, isolado, evolutivo, com a 001 atualizada sem perda.

**Independent Test**: `pnpm test:storage` e `pnpm test:environment`.

### Backend e armazenamento

- [X] T013 [US2] Atualizar `apps/backend/test/config.test.ts` e `apps/backend/test/test-env.ts` e implementar em `apps/backend/src/shared/config.ts`: `APP_DB_PASSWORD` segredo obrigatório (recusa ausente, vazio, `CHANGE_ME`, sem exibir), `APP_DB_HOST` padrão `appdb`, `APP_DB_PORT` padrão `5432` (FR-020, US2.5). Verificar: `pnpm --filter @whatsapp-agent/backend test`
- [X] T014 [US2] Definir `apps/backend/src/storage/storage.ts` (interface e `StorageUnavailableError` de contracts/storage.md), criar `apps/backend/test/fake-storage.ts` e atualizar/escrever testes em `apps/backend/test/{webhook,api-health,live,safe-errors,operator,session}.test.ts`: `503 STORAGE_UNAVAILABLE` na consulta e no aviso; `200` só após registrar; `401`/`400` antes de tocar o armazenamento; `/api/health` com `storage` `available` e `unavailable`, consultando integração e armazenamento em paralelo (dois atrasos de 3 s respondem abaixo de 4 s); `/health/ready` 503 até preparar e 200 depois, inclusive indisponível; operador, sessão e pareamento funcionam com armazenamento fora (FR-024 a FR-026, contracts/http-api.md)
- [X] T015 [P] [US2] Escrever `apps/backend/test/postgres-storage.test.ts` com `pg` falso e relógio falso: resposta aos 3,0 s é sucesso; sem resposta falha em 3,5 s; se `BEGIN` trava, a gravação nunca é enviada; se a soma trava, `COMMIT` nunca é enviado; conexão obtida depois do prazo é descartada sem comando; nada é regravado depois; evento `error` do pool e da conexão não vira exceção; não preparado recusa sem consultar (FR-024, plan "Armazenamento no backend")
- [X] T016 [P] [US2] Escrever `apps/backend/test/migrations.test.ts` (sem banco): leitura do registro antigo com os casos de data-model (inexistente, válido, inválido nos casos de `notices-store.test.ts`, `EACCES`/`EIO` lançam), sem escrever no arquivo, sem registrar conteúdo; preparação repetida a cada 2 s, tentativa limitada a 10 s, mensagem de log constante só quando a causa muda, sem texto de erro do `pg` (FR-023, FR-026, FR-028)
- [X] T017 [US2] Escrever `infra/test/appdb.test.mjs` (Dockerfile com tag explícita; `sh -n` nos scripts; `provision.sh` não altera senha de usuário existente, anula a senha do superusuário e descarta a saída do `psql`; atributos `NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION`) e criar `infra/appdb/{Dockerfile,start.sh,provision.sh,provisioned.sh,rotate.sh}` conforme contracts/environment.md; incluir `infra/appdb` em `infra/test/versions.test.mjs` (FR-019, FR-020). Verificar: `pnpm --filter @whatsapp-agent/infra test`
- [X] T018 [US2] Criar a suíte real: `infra/verify/compose.storage.yaml` (somente `appdb`, porta efêmera em `127.0.0.1`, senha sintética, projeto `whatsapp-agent-storage-test`), `infra/verify/storage.mjs` (confere disco, sobe, descobre a porta, roda a suíte, `down --volumes` também em falha), script raiz `test:storage` em `package.json`, `apps/backend/vitest.storage.config.ts`, script `test:storage` em `apps/backend/package.json`, `apps/backend/tsconfig.json` incluindo `test-storage`; depende de T017 para o `appdb`
- [X] T019 [US2] Escrever `apps/backend/test-storage/storage.test.ts` contra PostgreSQL real: banco vazio fica preparado; repetir não reaplica; etapa injetada que falha não deixa efeito e preserva dados; versão 99 faz falhar sem alterar nada; importação exatamente uma vez, interrompida e retomada, e pendente após erro de leitura; 100 gravações simultâneas somam exatamente 100; bloqueio liberado aos 3 s ainda confirma; bloqueio permanente falha em até 4 s sem gravar depois; senha errada não prepara; derrubar as conexões do backend não encerra o processo e ele volta a funcionar (FR-021, FR-023, FR-024, FR-026, SC-006)
- [X] T020 [US2] Implementar `apps/backend/src/storage/` (`postgres-storage.ts`, `deadline.ts`, `migrator.ts`, `migrations/`, `notices-repository.ts`, `storage.module.ts`, `index.ts`), remover o armazenamento em arquivo e `apps/backend/test/notices-store.test.ts` (casos migrados para T016 e T019); ligar nas áreas `apps/backend/src/features/{notices,status}/`, `AppModule.forRoot(config, storage?)`, mensagens em `apps/backend/src/shared/log.ts`, início e parada em `apps/backend/src/main.ts` sem bloquear a escuta. Verificar: `pnpm --filter @whatsapp-agent/backend test && pnpm --filter @whatsapp-agent/backend build && pnpm --filter @whatsapp-agent/infra test && pnpm test:storage`

### Ambiente

- [X] T021 [US2] Atualizar os testes `infra/test/{check-env,preflight,check-secrets,protections,docs}.test.mjs`: parte `appdb`, rede `storage` interna, volume `appdb_data`, `backend_data` somente leitura, pares proibidos sem rede em comum, cada senha de banco só nas partes permitidas, sem porta publicada; `APP_DB_PASSWORD` em `SECRETS`; logs de `appdb`; parâmetros de log no `command` do `appdb`; healthchecks de `backend` e `appdb` com `start_period` 165 s, intervalo 2 s e 3 tentativas; `backend` sem `depends_on`; `web` com `service_started` (FR-019, FR-020, FR-026, FR-027)
- [X] T022 [US2] Alterar `compose.yaml`, `compose.dev.yaml` (se necessário), `.env.example`, `infra/scripts/{preflight,check-env,check-secrets}.mjs`, `README.md` (item de configuração) e `infra/package.json` (build inclui `appdb` e `verify`) até T021 passar, sem mudar os serviços `postgres` e `evolution` (FR-022). Verificar: `pnpm test && pnpm check:env`
- [X] T023 [US2] Atualizar `infra/test/env.test.mjs` e `infra/test/root-scripts.test.mjs` e implementar em `infra/scripts/env.mjs`: `up` = preflight, `compose build`, linha `env: imagens construídas`, `compose up --detach --wait --wait-timeout 175`, parando no primeiro erro; `rotate` conforme contracts/environment.md; script `env:rotate` em `package.json`; comando no `README.md` (FR-020, FR-026). Verificar: `pnpm test`
- [X] T024 [US2] Atualizar `infra/test/check-retention.test.mjs` (relação, coluna, tipo, valor, versão, schema, função, objeto grande e banco não declarados reprovam indicando o local sem imprimir o valor; falha ao consultar o `appdb` não aprova; lista de etapas igual à de `apps/backend/src/storage/migrations/`) e implementar em `infra/scripts/check-retention.mjs` (FR-028, US2.12, SC-008). Verificar: `pnpm test`

### Web

- [X] T025 [US2] Escrever casos em `apps/web/test/status.test.tsx` (linha de armazenamento disponível, indisponível e desconhecido, nos dois idiomas; backend sem resposta: desconhecido; volta em até uma consulta de 10 s) e em `apps/web/test/operator.test.tsx` (consulta de avisos `503 STORAGE_UNAVAILABLE` vira alerta e some ao voltar, sessão e pareamento intactos); implementar em `apps/web/src/features/status/`, `apps/web/src/features/notices/`, catálogos e `docs/glossary.md` (FR-025, US2.7, SC-007). Verificar: `pnpm --filter @whatsapp-agent/web test`

### Ambiente completo

- [X] T026 [US2] Escrever `infra/test/verify-environment.test.mjs` e implementar a base em `infra/verify/environment.mjs` e `infra/verify/lib.mjs`: somente projetos `whatsapp-agent-verify*`, `.env` sintético em diretório temporário, porta própria, mínimo de 1,5 GB livres, seleção de cenários, nunca imprimir segredos, remoção de contêineres, volumes e imagens do projeto também em falha; script raiz `test:environment`; só módulos do Node. Verificar: `pnpm test`
- [X] T027 [US2] Cenário `novo` em `infra/verify/scenarios/novo.mjs` (contracts/environment.md): subida de volume vazio; porta e alcance do `appdb`; isolamento nos dois sentidos a partir de dentro de cada rede, com controle positivo, tentando ler, alterar, apagar e mudar estrutura, e confirmando recusa por autenticação; ambiente de cada parte sem a senha alheia; 100 avisos simultâneos somam 100; 10 ciclos de parar e subir preservam; `check:env`, `check:secrets`, `check:retention`; dado sintético plantado reprova e removido aprova; erro de chave duplicada provocado com valor sentinela não aparece nos logs do `appdb`; limpeza completa volta vazio (US2.3, US2.4, US2.11, US2.12, US2.15, US2.16, FR-027, FR-028, SC-006, SC-010, SC-012). Verificar: `pnpm test:environment novo`
- [X] T028 [US2] Cenário `atualizacao` em `infra/verify/scenarios/atualizacao.mjs`: construir o código de `ca4af61` via `git archive` em diretório temporário, subir, criar instância sintética na Evolution sem conectar (ou linha por SQL, registrando em `docs/decisoes.md`), marcador em `evolution_instances`, avisos sintéticos; subir o código atual no mesmo projeto acrescentando só `APP_DB_PASSWORD`; conferir saúde, mesmos tipos, horários e quantidades, soma de verificação do arquivo antigo, instância, marcador e superusuário `evolution` intactos; sem duplicar após parar/subir e reiniciar; isolamento como em T027; troca com `env.mjs rotate`: valor novo vale, antigo recusado, dados preservados (US2.1, US2.2, US2.11, US2.14, FR-022, SC-005, SC-012). Verificar: `pnpm test:environment atualizacao`
- [X] T029 [US2] Cenário `indisponibilidade` em `infra/verify/scenarios/indisponibilidade.mjs`: parar o `appdb`; estado público indisponível em até 10 s, backend saudável, operador e sessão sem falha do backend, consulta e aviso com `503` em até 4 s, nada gravado depois; religar: recuperado e saudável em até 30 s sem reiniciar; repetir com `appdb` congelado (`compose pause`); reiniciar o backend sem `appdb`: responde, não saudável, e recupera em até 30 s; registro antigo ilegível em volume novo: subida falha sem marcar importação e, corrigido, importa uma vez (US2.7-2.9, US2.13, SC-007). Verificar: `pnpm test:environment indisponibilidade`
- [X] T030 [US2] Cenário `prazo` em `infra/verify/scenarios/prazo.mjs` com `infra/verify/compose.delay.yaml` (atraso do `appdb` por variável), usando `env.mjs up` e cronometrando desde `env: imagens construídas`: atraso de 150 s termina com sucesso; nunca disponível termina com falha em até 180 s, nomeando parte não saudável, sem apagar dados nem exibir segredos; se os tempos não se cumprirem, ajustar `compose.yaml`/`env.mjs` e registrar em `docs/decisoes.md` (FR-026, US2.10, SC-007). Verificar: `pnpm test:environment prazo`
- [X] T031 [US2] Cenário `credencial` em `infra/verify/scenarios/credencial.mjs`: item ausente, vazio e de exemplo nomeado sem valor; com dados, mudar `APP_DB_PASSWORD` sem o procedimento e subir: falha em até 180 s identificando o `backend`, com contagens, versões e hash da senha em `pg_authid` inalterados e nenhum segredo nos logs; restaurar: saudável com os mesmos dados; versão 99 plantada: falha identificando o `backend` sem alterar o armazenamento (FR-020, FR-021, US2.5, US2.6). Verificar: `pnpm test:environment credencial`

## Phase 5: User Story 3 - Organização documentada e verificada (P2)

**Goal**: quem chega sabe onde colocar cada coisa.

**Independent Test**: indicar tela, operação, mensagem, cor e dado só com o documento; violar uma regra.

- [X] T032 [US3] Acrescentar a `infra/test/docs.test.mjs` a exigência de `docs/organization.md` com todas as regras `B*`/`W*` presentes em `infra/test/boundaries.test.mjs` e os cinco roteiros (tela, operação, mensagem, cor, dado persistido), os de operação e dado citando proteção de acesso, validação de entrada, códigos estáveis, log sem dados, etapa de evolução e conferência de retenção
- [X] T033 [US3] Escrever `docs/organization.md` (onde fica cada elemento na web e no backend, áreas, compartilhado, dependências permitidas e proibidas, intermediários de serviços externos, cinco roteiros) e ligar no `README.md`; conferir o código contra o documento, sem arquivos fora dele nem pastas vazias (FR-001, FR-002, US3.1, US3.2, SC-009). Verificar: `pnpm test`
- [X] T034 [US3] Comprovar `pnpm test` sem Docker, rede nem `.env` (renomear temporariamente o `.env`, `DOCKER_HOST=tcp://127.0.0.1:9`) e que uma violação temporária de cada grupo de regra reprova nomeando arquivo e regra (reverter); anotar em `specs/002-app-architecture/quickstart.md` "Resultados medidos" (FR-029, US3.3-3.5, SC-008)

## Phase 6: User Story 5 - Aparência padronizada com cores em tokens (P2)

**Goal**: componentes comuns e cores em um único lugar.

**Independent Test**: mudar um token e ver todas as telas mudarem; cor fora dos tokens reprova.

- [X] T035 [P] [US5] Escrever `apps/web/test/colors.test.ts` (regra `colors` de contracts/ui.md, um caso sintético por forma proibida, a exceção única do QR e a varredura) e `apps/web/test/contrast.test.ts` (lê `tokens.css`, calcula WCAG, pares obrigatórios, todo token em um par ou declarado não textual, caso sintético que reprova) (FR-012, FR-013, US5.2, SC-004, SC-008)
- [X] T036 [US5] Criar `apps/web/src/shared/theme/{tokens.css,base.css}` com os papéis do contrato, ligar `@tailwindcss/vite` em `apps/web/vite.config.ts`, importar em `apps/web/src/main.tsx`, ajustar `apps/web/Dockerfile` e `compose.dev.yaml` se necessário, até `contrast` passar (FR-012, FR-013, FR-015). Verificar: `pnpm --filter @whatsapp-agent/web test && pnpm --filter @whatsapp-agent/web build`
- [X] T037 [US5] Escrever `apps/web/test/ui.test.tsx` (Alert mantém `role="alert"`/`"status"`, estados com texto, controles com nome) e criar `apps/web/src/shared/ui/{button,input,label,card,alert,table,badge,cn}` e `apps/web/components.json` (FR-014, US5.4)
- [X] T038 [US5] Aplicar os componentes na moldura `apps/web/src/app/` e em `apps/web/src/features/*`, com `features/session/QrCode.tsx` (área branca fixa, exceção comentada), sem recursos externos, até `colors`, `literals`, `pseudo` e os testes existentes passarem (FR-014, FR-015, FR-017). Verificar: `pnpm verify`

## Phase 7: User Story 4 - Telas estreitas e largas (P2)

**Goal**: uso de 320 a 1920 pontos, teclado e toque.

**Independent Test**: `pnpm test:browser`.

- [X] T039 [US4] Configurar `apps/web/playwright.config.ts` (somente `chromium-headless-shell`, `vite build` + `vite preview` em loopback, sem vídeo, rastro ou captura), `apps/web/browser/fixtures.ts` (simulação de `/api/` com dados sintéticos para todos os estados), scripts `test:browser` em `apps/web/package.json` e `package.json`, `verify:real` em `package.json`, `.gitignore` (`test-results/`, `playwright-report/`), `apps/web/tsconfig.json`, `eslint.config.mjs`; conferir `playwright install --only-shell chromium` sem download nesta máquina (FR-029)
- [X] T040 [US4] Escrever `apps/web/browser/layout.spec.ts`: asserções de leiaute de contracts/ui.md nas larguras 320, 768, 1280 e 1920, nos dois idiomas, em todas as telas e estados, inclusive QR e tabela (FR-016, FR-017, US4.1-4.4, SC-003)
- [X] T041 [P] [US4] Escrever `apps/web/browser/interaction.spec.ts`: teclado (ordem, acionamento, foco visível, nomes acessíveis, alertas com `role`), alvos de ao menos 44 px abaixo de 768, troca de idioma com um clique em até 1 s sem recarregar e preservando estado, preferência após recarregar, contraste renderizado, todas as requisições para a própria origem, alteração do valor de um token muda os elementos do papel (FR-015, FR-018, US1.3, US1.4, US4.5, US4.6, US5.1, US5.3, US5.5, SC-002, SC-004, SC-010)
- [X] T042 [US4] Ajustar leiaute em `apps/web/src/app/`, `apps/web/src/shared/ui/` e `apps/web/src/features/*` até T040 e T041 passarem. Verificar: `pnpm verify && pnpm test:browser`

## Phase 8: Polish e gate do PR

- [X] T043 Atualizar `docs/architecture.md` (cinco partes, redes, volumes, comunicação `backend → appdb` com direção, protocolo e autenticação, proibições redeclaradas conforme o plan, onde há uso administrativo, saúde, tempos e ordem de subida, retenção, logs, "Reservado a histórias futuras") e `infra/test/docs.test.mjs` (cinco serviços e a nova comunicação) (FR-019, FR-030). Verificar: `pnpm test`
- [X] T044 [P] Atualizar `README.md` (descrição, pré-requisitos com navegador de teste e disco, cinco segredos, atualizar a partir da 001, trocar a senha do armazenamento, comandos `test:*` e `verify:real`, sequência antes do PR, `env:clean`) e exigir em `infra/test/docs.test.mjs` a citação desses comandos (FR-030, SC-005). Verificar: `pnpm test`
- [X] T045 [P] Atualizar `docs/whatsapp-pairing.md` com os textos da interface em inglês (e o seletor), linha de armazenamento, retenção em `appdb_data` e passo 8; teste em `infra/test/docs.test.mjs` de que cada texto citado entre aspas como rótulo existe em `apps/web/src/shared/i18n/messages/en.ts` (FR-030). Verificar: `pnpm test`
- [X] T046 [P] Acrescentar em `docs/validacao-final.md`, desmarcados: revisão humana dos textos `en`/`es` e do glossário; aparência em navegador; pessoa nova do clone ao ambiente saudável em até 15 minutos; sem marcar nem remover itens existentes (FR-031, US3.6). Verificar: `git diff docs/validacao-final.md` só com inclusões
- [X] T047 Medir SC-011 conforme `specs/002-app-architecture/quickstart.md` (subida seguinte até 2 min; modo de desenvolvimento até 10 s) com `COMPOSE_PROJECT_NAME=whatsapp-agent-002` e registrar os valores no mesmo arquivo
- [ ] T048 Gate final no último commit: `pnpm run pipeline`, `pnpm check:env`, `pnpm check:secrets`, `pnpm check:retention`, `pnpm verify:real` (em segundo plano, tempo longo); `git diff --name-only develop...HEAD` sem `.claude/`, constitution ou `CLAUDE.md`; `git ls-files` sem `.env`; limpar somente os recursos Docker desta feature; registrar resultados em `specs/002-app-architecture/quickstart.md` para o corpo do PR. Situação (revisão, 2026-12-05): verificações e registro concluídos; falta somente a limpeza dos recursos Docker, ação humana registrada em `docs/validacao-final.md`

## Dependencies & Execution Order

- Phase 1 → Phase 2 → US1 → US2 → US3 → US5 → US4 → Phase 8.
- T003 antes de T004/T005; T004 antes de T013; T005 antes de T006.
- US2: T013 → T014/T015/T016 → T017 a T026 em ordem → T027..T031 (um por vez; disco e tempo).
- T032/T033 dependem de T020 e T025. US5 depende de US1; US4 depende de US5.
- T048 por último.

## Parallel Opportunities

- US1: T006, T007; T009. US2: T015, T016. US5: T035. US4: T040, T041. Polish: T044, T045, T046.
- Cenários de ambiente nunca em paralelo.

## Implementation Strategy

Fundação sem mudança de comportamento primeiro; depois idiomas e armazenamento (P1), cada um com seu
teste independente; então documentação, aparência e responsividade. Fazer um commit por tarefa ou
grupo pequeno, sem push.
