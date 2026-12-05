---
description: "Tarefas da feature 003-accounts-auth"
---

# Tasks: Contas, login, administrador e isolamento de dados

**Input**: `specs/003-accounts-auth/` (spec, plan, research, data-model, contracts, quickstart)

**Tests**: obrigatórios (constitution IV). Escrever o teste antes e vê-lo falhar.

## Regras para toda tarefa

- Uma fase por vez, na ordem, com um agente novo por fase. Ler o plan, o contrato citado e os
  arquivos da fase. Terminar com o comando de **verificação da fase** em código 0, marcar as tarefas e
  fazer commit.
- Trabalhar somente no worktree de `feat/003-accounts-auth`. Não alterar `.claude/`,
  `.specify/memory/constitution.md` nem `CLAUDE.md`. Não ler arquivos `.env`.
- Dados, nomes e senhas sempre sintéticos (sentinelas `SENTINELA...`/`sentinela...`, e os testes
  conferem que não aparecem em log, resposta ou saída).
- Disco: antes de build ou download, ao menos 1,5 GB livres. Ambiente manual só com
  `COMPOSE_PROJECT_NAME=whatsapp-agent-002`. Nunca tocar volumes `whatsapp-agent_*`, executar
  `docker ... prune` ou `env:clean`.
- Nas fases 1 a 6, `pnpm test:environment` pode ficar desatualizado; é refeito na fase 7.

## Phase 1: Foundational - domínio e armazenamento de contas (complexidade: média-alta)

**Teste independente**: regras e armazenamento verificados sem mudar o comportamento atual.

- [X] T001 `pnpm install --frozen-lockfile && pnpm verify` como linha de base (sem mudança de código)
- [X] T002 [P] [US1] Testes em `apps/backend/test/account-rules.test.ts`: regras de nome e senha (data-model, FR-002, FR-003), hash `scrypt` (formato, verifica, recusa, sal distinto, NFC), token e chave de tentativas (HMAC, sem maiúsculas)
- [X] T003 [P] [US1] Implementar `apps/backend/src/features/accounts/{rules.ts,passwords.ts,tokens.ts,index.ts}` conforme o plan "Senhas, tokens e nomes". Teste: T002
- [X] T004 [P] [US1] Testes em `apps/backend/test/attempts.test.ts`: reservar, concluir com sucesso ou falha, quinta falha em janela deslizante de 15 min, bloqueio que não se prolonga, recomeço após o prazo, pendentes contando e vencendo em 60 s, excedente que não bloqueia, `expires_at`
- [X] T005 [US1] Implementar a regra pura em `apps/backend/src/features/accounts/attempts.ts`. Teste: T004
- [X] T006 [US1] Testes contra PostgreSQL real em `apps/backend/test-storage/accounts.test.ts` (e acrescentar as tabelas novas à limpeza de `apps/backend/test-storage/storage.test.ts`): cada método de `AccountStore`; criação simultânea de dois administradores e do mesmo nome; 20 `updateAttempts` simultâneos sem perda; `openAccess`/`changePassword` recusados após desativar ou redefinir; nenhuma conta criada pela preparação (FR-006); etapa 3 sobre banco da 002 com avisos preserva as contagens, e etapa 3 com falha não altera nada e conclui na repetição (US3.4); busca de senha, nome tentado e token legíveis nas tabelas encontra zero (SC-004). `vitest.storage.config.ts` já serializa os arquivos
- [X] T007 [US1] Criar `apps/backend/src/storage/accounts.ts` (interface do data-model), `accounts-repository.ts`, `migrations/0003-create-accounts.ts`; ligar em `migrations/index.ts`, `storage.ts` (`Storage.accounts`), `postgres-storage.ts` e `index.ts`; mover o tipo `AttemptState` para o armazenamento (a área o importa de `storage/index`). Teste: T006 por `pnpm test:storage`
- [X] T008 [US1] Armazenamento falso de contas em `apps/backend/test/fake-accounts.ts`, ligado em `test/fake-storage.ts` (mesma indisponibilidade); atualizar `test/fake-pg.ts` (`upToDate` com a etapa 3) e as listas de versões em `test/migrations.test.ts` e `test/postgres-storage.test.ts`
- [X] T009 [US3] Declarar etapa, tabelas, colunas e índices em `infra/scripts/check-retention.mjs`, com validações de nome, formato do hash, papel e linhas de `access`/`login_attempt` vencidas há mais de 24 h; casos em `infra/test/check-retention.test.mjs` (teste antes) (FR-020)

**Verificação**: `pnpm verify && pnpm test:storage`

## Phase 2: US1 e US2 - login, autorização e fim do operador (complexidade: alta)

**Teste independente**: com contas sintéticas semeadas no armazenamento falso, entrar, usar e sair;
cada rota recusada sem login e a conta comum.

- [X] T010 [US1] Testes em `apps/backend/test/access.test.ts` e ajudante `test/accounts.ts` (semear conta, entrar): US1.5 a US1.8 conforme contracts/http-api.md, 20 tentativas simultâneas (só 5 conferidas), campos vazios/longos `400`, expiração em 8 h, vários acessos da mesma conta (sair encerra só o atual), cookie, `503` sem armazenamento (nunca `401` de senha), conta desativada ou senha trocada durante a conferência, nada sensível na saída
- [X] T011 [US2] Testes em `apps/backend/test/authorization.test.ts`: tabela de **todas** as rotas com o nível esperado, comparada ao inventário do roteador (rota fora da tabela reprova, SC-002); para cada protegida: sem cookie, token inválido, expirado e encerrado `401`; conta comum `403` sem efeito na Evolution e no armazenamento; senha provisória `403 PASSWORD_CHANGE_REQUIRED`; administrador aceito; pedido sem `x-requested-with` ou sem JSON `403` (US2.7); segredo de operador antigo e cookie `operator_session` não dão acesso (US2.6); `/health/live` e `/api/operator/session` `404`; `/health/ready` sem login
- [X] T012 [US1] `apps/backend/src/features/accounts/access.service.ts`: login (reservar, conferir com custo igual para inexistente, concluir, abrir acesso), consulta e saída. Teste: T010
- [X] T013 [US1] `apps/backend/src/features/accounts/{session.controller.ts,accounts.module.ts}`: `POST`/`GET`/`DELETE /api/session` e cookie. Teste: T010
- [X] T014 [US2] `apps/backend/src/features/accounts/access.guard.ts`: guarda global `APP_GUARD`, `@Public()`, `@SignedIn()`, padrão administrador; mover para o arquivo a proteção `requireOwnRequest`. Teste: T011
- [X] T015 [US2] Aplicar em `features/{notices,session,status}` e `app.ts`/`app.module.ts`: tirar `OperatorGuard`, marcar webhook e saúde como públicos, remover `health/live`; ajustar `test/live.test.ts`. Teste: T011
- [X] T016 [US1] Campo `administrator` (`present`/`missing`/`unknown`) em `features/status/health.controller.ts`, em paralelo e abaixo de 4 s; casos em `test/api-health.test.ts` (teste antes) (US1.1, FR-011)
- [X] T017 [US2] Apagar `features/operator/` e `test/operator.test.ts`; remover `operatorSecret` de `shared/config.ts`; adaptar `test/{test-env,config.test,session.test,webhook.test,safe-errors.test}.ts` para o login de conta, incluindo aviso contado sem administrador (US3.3) e sessão/pareamento `503` sem armazenamento
- [X] T018 [US3] Remover `OPERATOR_SECRET` de `compose.yaml`, `.env.example` (quatro segredos; ajustar o comentário) e `infra/scripts/preflight.mjs`; ajustar `infra/test/{preflight,check-secrets,verify-environment}.test.mjs` e `check-env`; teste de que um arquivo com `OPERATOR_SECRET` sobrando passa no preflight (US3.2, FR-015)

**Verificação**: `pnpm verify && pnpm check:env`

## Phase 3: US4 e US5 - senha própria, gestão de contas e descarte (complexidade: média)

**Teste independente**: administrador cria uma conta, ela troca a provisória, é desativada, reativada
e redefinida, tudo pela API.

- [X] T019 [US5] Testes em `apps/backend/test/password.test.ts`: US5.1 a US5.5, ordem das recusas do contrato, `ACCESS_ENDED` na quinta falha, bloqueado por outro acesso mantém o acesso, demais acessos encerrados, `503` sem armazenamento
- [X] T020 [US5] `PUT /api/session/password` em `features/accounts/{access.service.ts,session.controller.ts}`. Teste: T019
- [X] T021 [US4] Testes em `apps/backend/test/management.test.ts`: US4.1 a US4.6, US2.5, lista com exatamente `name,role,status,createdAt`, nome em uso (maiúsculas e desativada), criação simultânea, `404`, redefinir desativada, 0 operações com acessos anteriores (SC-006), gestão funcionando com a integração fora; acrescentar as rotas à tabela de `test/authorization.test.ts`
- [X] T022 [US4] `features/accounts/{management.service.ts,accounts.controller.ts}` conforme o contrato (nome só no corpo). Teste: T021
- [X] T023 [US4] Testes em `apps/backend/test/purge.test.ts` (relógio falso): apaga vencidos ao iniciar e a cada 60 s, ignora armazenamento fora e retoma, para no encerramento
- [X] T024 [US4] `features/accounts/purge.service.ts`, iniciado por `main.ts` junto do armazenamento e parado no encerramento. Teste: T023 (FR-020)
- [X] T025 [US4] Teste de ponta a ponta em `apps/backend/test-storage/api.test.ts`: a aplicação sobre o PostgreSQL real percorre criar conta, entrar, trocar, desativar, reativar, redefinir; reinício da aplicação não revive acesso encerrado; `appdb` indisponível dá `503` (parar o armazenamento da aplicação de teste com credencial ou porta inválida)

**Verificação**: `pnpm verify && pnpm test:storage`

## Phase 4: US1 - comandos de máquina (complexidade: média)

**Teste independente**: `create` e `recover` com entrada sintética, sobre armazenamento falso e real.

- [X] T026 [P] [US1] Testes em `apps/backend/test/terminal.test.ts` com terminal falso: modo bruto antes do pedido, senha sem eco, Backspace, Ctrl+C/Ctrl+D, modo restaurado; sem terminal, uma linha por pedido
- [X] T027 [P] [US1] `apps/backend/src/features/accounts/terminal.ts`. Teste: T026
- [X] T028 [US1] Testes em `apps/backend/test/admin-command.test.ts`: cada linha de contracts/cli.md (US1.2 a US1.4, US1.9, US1.10, sem administrador, não preparado, interrupção, confirmação diferente, saída sem senha, falha inesperada sem exceção impressa)
- [X] T029 [US1] `features/accounts/admin-command.ts`, entrada `apps/backend/src/admin.ts`, e em `storage/` a conexão que só confere a versão sem aplicar etapas (teste em `test/postgres-storage.test.ts`); admitir `admin.ts` como arquivo solto em `infra/test/boundaries.test.mjs` e `docs/organization.md`. Teste: T028
- [X] T030 [US1] Testes em `infra/test/admin.test.mjs`: argumentos extras recusados sem eco, ambiente parado, `-T` sem terminal, código repassado
- [X] T031 [US1] `infra/scripts/admin.mjs` e scripts `admin:create`/`admin:recover` no `package.json` da raiz; conferir que `apps/backend/Dockerfile` (runtime e dev) leva `dist/admin.js`. Teste: T030
- [X] T032 [US1] Caso em `apps/backend/test-storage/admin.test.ts`: aplicação no ar com administrador bloqueado e com acesso aberto; o comando, com outro `PostgresStorage`, redefine; sem reiniciar, o acesso antigo é recusado, o bloqueio sumiu, a senha nova entra, contas comuns e avisos não mudam; com banco sem etapas o comando falha e nada cria (US1.9)

**Verificação**: `pnpm verify && pnpm test:storage`

## Phase 5: US1, US2 e US5 - interface de login e por papel (complexidade: média-alta)

**Teste independente**: com `/api/` simulado, cada estado do plan "Interface web".

- [X] T033 [US1] Reescrever `apps/web/test/fake-backend.ts` conforme o contrato e criar `apps/web/test/access.test.tsx` (substitui `operator.test.tsx`, preservando os casos de sessão, pareamento, QR e alertas): login, `INVALID_CREDENTIALS`, `TRY_LATER`, `503`, aviso de administrador ausente e desconhecido, expiração/`401`, senha provisória, conta comum sem WhatsApp nem gestão e sem pedidos a essas rotas, duas contas em sequência (US2.8), nada em `localStorage`/`console`
- [X] T034 [US1] Ajustar `apps/web/src/shared/api/` (corpo em chamadas protegidas; `503` distinto de `401`) e `shared/alerts/` (mensagens dos códigos novos). Teste: T033
- [X] T035 [US1] `apps/web/src/features/accounts/{api.ts,useAccess.ts,SignIn.tsx,index.ts}`: login, consulta a cada 10 s, repetição quando indisponível. Teste: T033
- [X] T036 [US5] `features/accounts/ChangePassword.tsx` (atual, nova, confirmação conferida na tela; motivos do contrato; `ACCESS_ENDED` volta ao login com a mensagem). Teste: T033
- [X] T037 [US2] `apps/web/src/app/{App.tsx,Workspace.tsx}` (substitui `OperatorPanel.tsx`): composição por estado e papel, `key` pelo nome, nome de acesso e sair; `features/session/SessionPanel.tsx` perde o sair; apagar `features/operator/`. Teste: T033
- [X] T038 [US1] `features/status/StatusPanel.tsx` repassa `administrator` à moldura, que mostra o aviso com `pnpm admin:create` só em `missing`; ajustar `features/status/api.ts` e `test/status.test.tsx` (US1.1)
- [X] T039 [US1] Catálogos `shared/i18n/messages/{en,es}.ts` (remover chaves do operador, inclusive em `page.title`) e `docs/glossary.md`; ajustar `test/{language,locale,pseudo-locale,literals,catalog,app}.test.ts*` (FR-023)
- [X] T040 [US2] Adaptar `apps/web/browser/{fixtures,layout.spec,interaction.spec}.ts` ao contrato: estados anônimo, sem administrador, senha provisória, comum e administrador, nos dois idiomas e larguras, com teclado e contraste

**Verificação**: `pnpm verify && pnpm test:browser`

## Phase 6: US4 - interface de gestão de contas (complexidade: média)

**Teste independente**: administrador cria, desativa, reativa e redefine pela tela simulada.

- [X] T041 [US4] Testes em `apps/web/test/accounts.test.tsx` (acrescentar as rotas em `test/fake-backend.ts`): lista (nome, papel, estado, criação formatada), criar, `NAME_IN_USE`, regras, desativar, reativar, nova provisória, sem ações na linha do administrador, resposta perdida seguida de "nome em uso", campos de senha limpos após enviar
- [X] T042 [US4] `apps/web/src/features/accounts/{management-api.ts,AccountsPanel.tsx}` com os componentes de `shared/ui`, ligado em `app/Workspace.tsx`. Teste: T041
- [X] T043 [US4] Textos novos em `shared/i18n/messages/{en,es}.ts` e `docs/glossary.md`. Teste: `test/catalog.test.ts` e `pseudo-locale.test.tsx`
- [X] T044 [US4] Casos da gestão em `apps/web/browser/{fixtures,layout.spec,interaction.spec}.ts`: 320 a 1920 sem rolagem horizontal da página, alvos de 44 px, teclado, contraste, nomes de 32 caracteres
- [X] T045 [US4] Teste do fluxo do SC-005 em `apps/web/test/accounts.test.tsx`: criar conta, sair, entrar com a provisória, trocar e chegar à área da conta

**Verificação**: `pnpm verify && pnpm test:browser`

## Phase 7: US3 - ambiente real, documentação e entrega (complexidade: alta; usa Docker)

**Teste independente**: atualização real da 002 e ambiente novo, com dados sintéticos.

- [X] T046 [US3] `infra/verify/lib.mjs` aceita entrada padrão nos comandos; em `scenarios/common.mjs`: criar administrador pelo `infra/scripts/admin.mjs`, `login` de conta (e `operatorLogin` com `OPERATOR_SECRET` sintético para versões antigas), nomes e senhas sintéticos em `expectCleanLogs`; testes em `infra/test/verify-environment.test.mjs`
- [X] T047 [US1] `infra/verify/scenarios/novo.mjs`: saudável sem administrador, `administrator: missing`, avisos contados antes dele (US3.3), criar, repetir falha, conta comum recusada em cada rota protegida pela web, bloquear e recuperar com o backend no ar (mesmo `startedAt`), nome ausente dos logs, `check:retention` ok com contas e reprovando linha de `access` vencida plantada (SC-004)
- [X] T048 [US2] `scenarios/indisponibilidade.mjs`: sem armazenamento login, sessão, pareamento e avisos `503`, `administrator: unknown`, comando falha sem efeito; volta em até 30 s sem reinício; revisar `credencial.mjs` e `prazo.mjs`
- [X] T049 [US3] `scenarios/atualizacao.mjs` (origem 001) com `operatorLogin` no ambiente antigo e administrador depois da atualização
- [X] T050 [US3] Novo `scenarios/atualizacao-002.mjs` (origem `c8ed978`) registrado em `infra/verify/environment.mjs`: avisos e instância sintética, `.env` ainda com `OPERATOR_SECRET`, `env:up` sem editar, avisos antes do administrador, criar, mesmas contagens (mais as novas) e mesma instância, volumes preservados, segredo antigo sem acesso (SC-003, FR-022)
- [X] T051 [P] [US1] `README.md`: quatro segredos, criar e recuperar o administrador, contas, atualizar a partir da 002, comandos; casos em `infra/test/docs.test.mjs` (comandos `admin:*` e a seção de atualização), teste antes (FR-024, SC-001)
- [X] T052 [P] [US2] `docs/architecture.md` (comunicações do plan, quem chama o quê, dados e retenção, saúde sem armazenamento), `docs/organization.md` (área `accounts`, guarda e negação por padrão), `docs/glossary.md`; revisar `.env.example` (FR-024)
- [X] T053 [P] [US2] `docs/whatsapp-pairing.md`: roteiro com login do administrador e o que fica retido (FR-024)
- [X] T054 [US3] Busca por `operador`/`OPERATOR`/`operator` fora de `specs/`: só restam a instância `operator` da Evolution, a atualização e os cenários antigos. Verificar: `git grep -in "operator\|operador" -- . ':!specs'` revisado
- [X] T055 [US3] `pnpm verify:real` inteiro com código 0
- [X] T056 [US3] `COMPOSE_PROJECT_NAME=whatsapp-agent-002 pnpm run pipeline`, depois `check:env`, `check:secrets`, `check:retention` com a mesma variável. Os volumes desse projeto foram criados com o `.env` sintético do worktree `002-app-architecture`: copiá-lo com `cp` para este worktree, sem abrir nem exibir; se a permissão negar ou o arquivo faltar, parar e reportar BLOQUEADO, sem limpar volumes. Ao final, `env:down` e conferir `git status` sem `.env`
- [X] T057 [US3] Registrar resultados em `specs/003-accounts-auth/quickstart.md` e revisar os itens da 003 em `docs/validacao-final.md` (não marcar). Verificar: `pnpm verify`

**Verificação**: T055 e T056 com código 0, e `pnpm verify`

## Dependencies

Fases em sequência: 1 → 2 → 3 → 4; 5 depende de 3; 6 de 5; 7 de 4 e 6. `[P]`: arquivos distintos
dentro da fase.

## Cobertura (analyze)

| Requisito | Tarefas |
|---|---|
| FR-001 a FR-004 | T002, T003, T006, T007, T021 |
| FR-005, FR-006 | T026 a T032, T047 |
| FR-007 a FR-010 | T004, T005, T010 a T014, T019, T020 |
| FR-011 a FR-016 | T011, T014 a T018, T054 |
| FR-017, FR-018 | T019 a T022, T036, T041, T042 |
| FR-019, FR-020 | T006, T009, T010, T023, T024, T047 |
| FR-021 | regras gerais; T046 |
| FR-022 | T006, T018, T049, T050 |
| FR-023 | T039, T040, T043, T044 |
| FR-024 | T051 a T053 |
| US1 | T010, T016, T028, T032, T033, T038, T047 |
| US2 | T011, T033, T037, T047, T048 |
| US3 | T006, T017, T018, T050 |
| US4, US5 | T019, T021, T025, T041, T045 |
| SC-001, SC-005 | fluxo em T028, T045, T047; medição humana em `docs/validacao-final.md` |
| SC-002 a SC-004, SC-006 | T011, T050, T006 e T047, T021 |

## Phase 8: Convergence (complexidade: baixa; sem Docker de ambiente)

Revisão do Tech Lead, ciclo 1. Teste antes do código.

- [X] T058 Mostrar no cartão de estado a existência do administrador como desconhecida ("Administrator: unknown" / "Administrador: desconocido") quando a saúde já foi consultada e o valor é `unknown` (inclusive sem resposta do backend); nenhuma linha nova para `present` ou `missing` nem antes da primeira resposta, e o aviso de criação continua só em `missing`. Arquivos: `apps/web/src/features/status/StatusPanel.tsx`, `apps/web/src/shared/i18n/messages/{en,es}.ts` (reusar `state.unknown`), `docs/glossary.md` se surgir termo novo. Testes: `apps/web/test/status.test.tsx` (en e es), `test/pseudo-locale.test.tsx`; a tela "estado indisponível e login com erro" de `apps/web/browser/fixtures.ts` cobre o leiaute per spec Edge Cases "Armazenamento indisponível", FR-011 (partial)
- [ ] T059 Na troca de senha, traduzir `400 BAD_REQUEST` (senha atual vazia ou com mais de 128 caracteres) para a mensagem de senha atual incorreta (`error.currentPasswordIncorrect`) em vez da falha genérica; os campos são limpos e nada muda. Arquivos: `apps/web/src/features/accounts/ChangePassword.tsx`, `apps/web/test/fake-backend.ts`; teste em `apps/web/test/access.test.tsx`. Registrar em `specs/003-accounts-auth/contracts/http-api.md`, na rota `PUT /api/session/password`, `400 BAD_REQUEST` (atual ausente, vazia ou longa: sem conferir nem contar) per US5/AC3 (partial)

**Verificação**: `pnpm verify && pnpm test:browser`
