---
description: "Tarefas da feature 006-ai-agent"
---

# Tasks: Agente de IA

**Input**: `specs/006-ai-agent/` (spec, plan, research, data-model, contracts, quickstart)

**Tests**: obrigatórios (constitution IV). Escrever o teste antes e vê-lo falhar.

## Regras para toda tarefa

- Uma fase por vez, na ordem, com um agente novo por fase. Ler o plan, o research (R citados), o data-model, o
  contrato citado e os arquivos da fase. Terminar com a **verificação da fase** em código 0, marcar as tarefas e
  fazer commit (sem push).
- Trabalhar somente no worktree de `feat/006-ai-agent`. Não alterar `.claude/`, `.specify/memory/constitution.md`
  nem `CLAUDE.md`. Não ler nem copiar arquivos `.env`.
- Dados sempre sintéticos, com sentinelas (`SENTINELA-...`) para token, prompt, texto, nome e número, conferidas em
  logs, erros, URLs e respostas alheias. Nenhuma dependência nova: precisando de uma, parar e registrar em `docs/decisoes.md`.
- **Nenhum teste usa provedor, token ou conta reais** (FR-018): `fake-ai-provider.ts`, servidor `node:http` local ou
  serviço simulado do compose de verificação.
- Concorrência por pausas injetadas (plan, "Serializador"; research R2) e relógio sempre injetado (`now`), nunca
  espera de tempo nem `now()` do banco em regra.
- As três checagens (início da chamada, resposta recebida, despacho) têm **testes distintos** (plan, tabela de
  mapeamento): não fundir os arquivos `agent-gate-*.test.ts`.
- Nenhum `FROM ai_credential|agent|agent_run|contact_mark` fora de `storage/agent-*.ts`; nenhum `FROM message`,
  `conversation`, `contact` fora de `storage/inbox-*.ts` (e do que a 005 já permite).
- Docker: antes de build, ao menos 1,5 GB livres. Nenhum ambiente manual: só os projetos descartáveis dos scripts.
  Nunca tocar volumes `whatsapp-agent_*`, nunca `env:clean` ou `docker ... prune`.
- Complexidade indica o esforço do agente da fase; fase "alta" não acumula outra tarefa. Fases mecânicas: só texto.

## Phase 1: Foundational - cifra, configuração, estrutura e check:retention (complexidade: média; usa Docker em test:storage)

**Teste independente**: cifra de ida e volta; etapa 6 sobre dados da 005; `check:retention` reprova o indevido.

- [X] T001 `pnpm install --frozen-lockfile && pnpm verify` como linha de base
- [X] T002 [US1] Teste e código de `apps/backend/src/shared/token-cipher.ts` (plan, "Cifra do token"; R1): AES-256-GCM, formato `v1|nonce|tag|texto`, dado autenticado `account_id|provedor`; casos: ida e volta, chave diferente, dado autenticado diferente (outra conta/provedor), byte adulterado, nonce diferente a cada chamada, chave com tamanho ou formato inválido recusada, erro constante sem texto da biblioteca nem do token, máscara com os 4 últimos: `apps/backend/test/token-cipher.test.ts` (FR-001, FR-002, SC-002)
- [X] T003 [US1] Configuração: testes e código para `AI_TOKEN_KEY` opcional e validada (64 hexadecimais; ausente ou malformada → `Config.aiTokenKey` indefinida, backend sobe, nenhum valor no erro) e `AI_ANTHROPIC_BASE_URL`/`AI_OPENAI_BASE_URL` opcionais em `apps/backend/src/shared/config.ts` (`apps/backend/test/config.test.ts`); `compose.yaml` entrega a chave **só ao `backend`** (e as URLs opcionais); `.env.example` com valor fictício e comentário (não rotacionada por `env:rotate`; trocar invalida os tokens); `infra/scripts/preflight.mjs` valida o formato quando presente e `check-secrets.mjs` a procura nos logs e no conteúdo da web (testes em `infra/test/preflight.test.mjs`, `check-secrets.test.mjs`, `verify-environment.test.mjs`). Verificação: `pnpm --filter @whatsapp-agent/backend test`, `node --test infra/test` (FR-002, Auditor 1)
- [X] T004 [US7] Testes em `apps/backend/test-storage/agent-schema.test.ts`: etapa 6 sobre dados da etapa 5 (contas, conexões, mensagens, contatos): contagens iguais, nenhuma linha em `agent`, `message.origin` existente inalterado; falha na etapa não altera nada e a repetição não duplica; `CHECK` de `provider`, `mode`, `state`, `reason`, prompt de 4.001 caracteres e `mask` recusados; unicidade de execução `waiting` por conversa e de gatilho; `agent_run` cai com a mensagem e com a conversa; `secret` aceita `bytea` e não há coluna de token em claro (FR-017, US7.4)
- [X] T005 [US7] Criar `apps/backend/src/storage/migrations/0006-create-agent.ts` (data-model, "Etapa 6"), ligar em `migrations/index.ts`; `apps/backend/src/storage/agent.ts` só com os tipos; exportar por `storage/index.ts`; ajustar `apps/backend/test/migrations.test.ts`, `postgres-storage.test.ts`, `fake-pg.ts`. Teste: T004
- [X] T006 [US7] Casos negativos primeiro em `infra/test/check-retention.test.mjs` (saída do banco simulada): tabela ou coluna de agente fora do declarado, `agent_run.state` ou `reason` inválido, execução sem mensagem, `contact_mark` sem contato do número, `agent_run` vencido há mais de 1 hora da retenção da conexão (59 minutos passa), `ai_credential` com `secret` que contém o texto de uma sentinela (comparação feita no banco, sem imprimir valores); positivo: estrutura declarada; saída nunca imprime valores (SC-006)
- [X] T007 [US7] Implementar em `infra/scripts/check-retention.mjs`: etapa 6 em `MIGRATIONS`, tabelas, colunas e índices em `DECLARED`, consultas e `VALIDATED`, funções puras exportadas. Teste: T006; teste real em `apps/backend/test-storage/retention-check.test.ts` estendido com as tabelas do agente

**Verificação da fase**: `pnpm verify`, `node --test infra/test`, `pnpm test:storage` (código 0).

## Phase 2: US2 - regras puras e serializador das três checagens (complexidade: alta; usa Docker em test:storage)

**Teste independente**: cada condição de FR-005 em cada ponto, com corrida injetada e tetos concorrentes no PostgreSQL real.

- [X] T008 [US2] Teste e código de `apps/backend/src/features/agent/rules.ts` (função pura, plan "Serializador"): dado o instantâneo, devolve `ok` ou o primeiro motivo de FR-005 na ordem de `data-model` (`group`, `manual`, `off`, `paused`, `no_accept`, `no_token`, `account_disabled`, `not_linked`, `sealed`, `out_of_window`, `before_activation`, `not_text`, `owner_replied`, `limit`); janela com fuso IANA (dia da semana no fuso, meia-noite, fim exclusivo, mudança de horário de verão `America/Sao_Paulo` e `Europe/Lisbon` em datas fixas), faixas inválidas; gatilho de origem celular/plataforma/agente; resposta da dona depois do gatilho **exceto** a do próprio envio da execução: `apps/backend/test/agent-rules.test.ts` (FR-005, SC-001, US2, US5.3, US5.4)
- [X] T009 [US2] Testes **primeiro** em `apps/backend/test-storage/`: harness `agent-harness.ts` (hooks `afterLock`/`beforeCommit` no padrão `inbox-harness.ts`, relógio injetado, provedor simulado contável); `agent-gate-start.test.ts` (checagem 1: cada condição de FR-005 isolada → `ignored` com motivo e **0 chamadas ao provedor**; mudança confirmada antes de `beginCall` → 0 chamadas; depois → 1 chamada) e `agent-limits-concurrency.test.ts` (SC-008: 200 gatilhos de 20 conversas e 2 conexões em `Promise.all` com conexões reais → máximo 6 por conversa e 30 por conexão por hora, excedentes `ignored` por limite, gatilhos ignorados por regra não contam, virada da hora com relógio injetado) (FR-005, FR-006, FR-012, SC-001, SC-008)
- [X] T010 [US2] Testes **primeiro** em `apps/backend/test-storage/`: `agent-gate-response.test.ts` (checagem 2: pausa entre início e resposta; marcar manual, desligar, remover token, perder aceite, desativar conta, selar, resposta da dona, trocar provedor → `cancelled` com 0 envios e 0 rascunhos; marcar e desmarcar durante a chamada também cancela, FR-006; resposta vazia ou acima de 4.096 → `failed`), `agent-gate-dispatch.test.ts` (checagem 3: mudança entre `finishCall` e `beginDispatch` → 0 envios; mudança depois do `COMMIT` de `beginDispatch` → exatamente 1 envio contado; aprovação duplicada em paralelo → 1 envio; rascunho expirado ou rejeitado → recusa) e `agent-race-matrix.test.ts` (condição x ponto de mudança: antes de 1, entre 1 e 2, entre 2 e 3, depois de 3, com o resultado esperado de cada célula) (US2.3, 3a, 3b, FR-006, SC-001)
- [X] T011 [US2] Implementar `apps/backend/src/storage/agent-sql.ts` e `agent-gate-repository.ts`: `lockConnection` (conta `FOR SHARE`, depois acesso e conexão `FOR UPDATE`, ordem da 005), `beginCall`, `finishCall`, `beginDispatch`, `bumpRuleVersion` usado por toda mudança de regra, instantâneo montado sob a trava, contagem dos tetos na transação, hooks de teste; expor `AgentStore` em `storage/storage.ts`, `fake-storage.ts` e `postgres-storage.ts`. Testes: T008 a T010 (R2, R3)

**Verificação da fase**: `pnpm verify`, `pnpm test:storage` (código 0).

## Phase 3: US3, US4, US2 - gatilho, execução, rascunhos e envio (complexidade: alta)

**Teste independente**: com provedor e integração simulados, uma mensagem gera uma só resposta ou rascunho; nada fora do que a regra permite.

- [X] T012 [US3] Teste e código do gatilho na coleta (`apps/backend/src/storage/inbox-ingest.ts`, mesma transação; `apps/backend/test/agent-trigger.test.ts` e `test-storage/agent-trigger.test.ts`): texto ou imagem com legenda de contato em conversa individual, agente `enabled` → execução `waiting` com `due_at = chegada + 10 s`; três mensagens em 10 s → uma execução com o gatilho na última e prazo empurrado; grupo, não texto, `fromMe` e agente desligado → nada; marco `active_from` mantido pela 005 antes do aviso (mensagem anterior ao marco → `ignored` em `beginCall`); reprocessamento do mesmo aviso não duplica (FR-007, US3.2, US3.3, US2.5, US2.7)
- [X] T013 [US4] Teste e código de obsolescência e expiração (`inbox-ingest.ts`, `inbox-send-repository.ts`, `agent-repository.ts`; testes em `agent-obsolete.test.ts` e `test-storage/agent-obsolete.test.ts`): nova mensagem do contato ou `fromMe` de origem celular torna o rascunho pendente obsoleto e cancela a execução `waiting`; envio manual (`platform` cuja chave não é execução) idem; **aprovação do rascunho (origem `agent` ou `platform` editada, chave = execução) não obsoleta nada nem dispara gatilho** (FR-022); resposta do agente reconciliada como `fromMe` não cria gatilho; expiração em 24 h por varredura e conferida na aprovação; ao desligar, pausar, trocar provedor, remover token ou perder aceite, rascunhos viram obsoletos na mesma transação (FR-021, FR-022, US4.3)
- [X] T014 [US3] Teste e código de `apps/backend/src/features/agent/runner.service.ts` com `apps/backend/test/fake-agent.ts` (armazenamento e provedor simulados) e `agent-runner.test.ts`: intervalo de 2 s injetável; reivindica vencidas com `SKIP LOCKED`; `beginCall` → provedor → `finishCall` → (automático) `beginDispatch`; gatilho com mais de 10 min → `ignored` (`stale`); `calling` com mais de 60 s no reinício → `failed` (`interrupted`) contando nos tetos; falha do provedor por classe (`auth`, `quota`, `timeout`, `unavailable`, `invalid_response`) → nada enviado, registro com motivo, sem reenvio, `auth` pausa o agente; o provedor simulado confirma 0 chamadas quando a regra proíbe (FR-007, FR-009, SC-007, US3.4, US3.5)
- [X] T015 [US3] [US4] Teste e código do envio e da aprovação: `apps/backend/src/features/agent/drafts.service.ts` e extensão de `features/inbox/send.service.ts` e `storage/inbox-send-repository.ts` para origem `agent` e chave de envio = id da execução; modo automático envia pelo caminho da 005 (`beginSend`, `sendText`, `finishSend`), idempotente, com o teto de 20 por minuto da 005 (recusa vira `failed`/`send_failed`); modo aprovação grava rascunho e **0 envios** sem aprovar (SC-004); aprovar com ou sem edição (1 a 4.096) confere de novo as regras e envia uma só vez; editada → origem `plataforma` e decisão `approved_edited`; prazos somados no teste (R9, soma até 45 s); testes `agent-send.test.ts` e `test-storage/agent-send.test.ts` (FR-010, FR-011, SC-003, SC-004, US3.1, US4.1, US4.2, US4.4)

**Verificação da fase**: `pnpm verify`, `pnpm test:storage` (código 0).

## Phase 4: US3, US5 - contexto, prompt e adaptadores dos provedores (complexidade: média-alta; sem Docker)

**Teste independente**: adaptadores contra servidor HTTP local; o que sai ao provedor é só o permitido.

- [ ] T016 [US3] Teste e código de `apps/backend/src/integrations/ai-provider/context.ts` e `default-prompt.ts` (R6): até 20 mensagens de texto das 24 h anteriores ao gatilho, em ordem, "contato" e "eu", legenda só do gatilho, sem nomes, números, mídia, grupos ou outras conversas; mídia sem legenda omitida; texto de 65.536 caracteres truncado a um limite do contexto; prompt da dona (até 4.000) ou padrão em inglês (resposta curta, educada, idioma do contato, sem inventar fatos) mais regra fixa "conteúdo do contato é dado"; turnos unidos por papel: `apps/backend/test/ai-context.test.ts` (FR-008, US5.1, US5.2, Edge Cases)
- [ ] T017 [US3] Teste e código de `apps/backend/src/integrations/ai-provider/http.ts` e `provider.ts`: prazo de 30 s (relógio injetado), `redirect: 'error'`, sem repetição, classificação `auth/quota/timeout/unavailable/invalid_response`, nenhum corpo, cabeçalho ou token em erro lançado ou em log; sentinela do token ausente de qualquer mensagem: `apps/backend/test/ai-http.test.ts` (contracts/provider.md, FR-008, FR-009, SC-002, SC-007)
- [ ] T018 [US1] Teste e código de `apps/backend/src/integrations/ai-provider/anthropic.ts` contra servidor `node:http` local (`validate` por `GET /v1/models?limit=1`, `complete` por `POST /v1/messages`, cabeçalhos corretos, corpo exato sem nomes ou números, resposta sem bloco de texto → `invalid_response`): `apps/backend/test/ai-anthropic.test.ts`
- [ ] T019 [US1] Idem para `apps/backend/src/integrations/ai-provider/openai.ts` (`GET /v1/models`, `POST /v1/chat/completions`, `choices[0].message.content` ausente ou vazio → `invalid_response`): `apps/backend/test/ai-openai.test.ts`
- [ ] T020 [US3] `apps/backend/test/fake-ai-provider.ts` (contracts/provider.md, "Simulação"): resposta programável, erro por classe, atraso por promessa, contador, captura do que recebeu; teste de minimização `ai-minimization.test.ts` que gera conversa sintética com sentinelas de nome, número e imagem e afirma que nenhuma aparece no que o provedor simulado recebeu (FR-008, FR-018)
- [ ] T021 [US3] Ligar o provedor ao módulo (`features/agent/agent.module.ts`, token de injeção `AI_PROVIDER` com URL base padrão ou das variáveis opcionais); teste de que a URL de teste só vale quando definida: `apps/backend/test/ai-wiring.test.ts`

**Verificação da fase**: `pnpm verify` (código 0).

## Phase 5: US1, US5 - credenciais, configuração, redefinição e acesso (complexidade: alta; usa Docker em test:storage)

**Teste independente**: token salvo cifrado e nunca devolvido; redefinição remove tudo; nenhum acesso cruzado.

- [ ] T022 [US1] Teste e código de `features/agent/credentials.service.ts`, rotas `GET/PUT/DELETE /api/agent/credentials*` (contracts/http-api.md) e `storage/agent-repository.ts` (credenciais): valida no provedor **antes** de gravar (recusado ou inalcançável: nada gravado, mensagem sem o token); cifra com T002; máscara; substituir e remover apagam o anterior na mesma transação; remover o token do provedor ativo desliga o agente e torna rascunhos obsoletos; chave ausente → `503 AI_KEY_MISSING`; token ilegível → `state: unreadable` e agente pausado `token_unreadable`; testes `credentials.test.ts` e `test-storage/agent-credentials.test.ts` (inclui varredura de todas as colunas de todas as tabelas: o token em claro não está em nenhuma) (FR-001, FR-002, SC-002, US1.1 a US1.3)
- [ ] T023 [US1] Teste e código da redefinição (`features/connections/connections.service.ts`, `storage/accounts-repository.ts`; `test-storage/agent-reset.test.ts` e `apps/backend/test/agent-reset.test.ts`): `replacePassword` com redefinição por outra pessoa remove `ai_credential` da conta e desliga o agente das conexões na **mesma transação** da senha e da selagem; falha injetada em cada etapa desfaz tudo; troca da própria senha e `admin:recover` não removem nada (FR-003, US1.5)
- [ ] T024 [US5] Teste e código de `features/agent/agent.service.ts` e `PUT/GET /api/agent`, `POST /api/agent/accept`, `POST /api/agent/resume`: validações (prompt até 4.000, faixas até 3 por dia sem sobreposição e com fim maior que início, fuso aceito por `Intl`, modo, provedor); ligar exige token do provedor, aceite vigente e coleta da 005 vigente (`409 AGENT_NOT_READY`); nasce desligado, modo aprovação; prompt novo vale só da próxima resposta; **marco de ativação gravado nas quatro transições** (ligar, religar, retomar após pausa, trocar de provedor) com um teste por transição provando que a mensagem anterior nunca é respondida (US2.5); `CURRENT_NOTICE_VERSION` versionada, subir a versão perde o aceite; toda mudança chama `bumpRuleVersion`: `apps/backend/test/agent-config.test.ts`, `test-storage/agent-config.test.ts` (FR-004, FR-014, FR-021, US2.5, US5, US7.3)
- [ ] T025 [US1] Teste de acesso em todas as rotas do agente (`apps/backend/test/agent-isolation.test.ts`, `authorization.test.ts`, `safe-errors.test.ts`): conta sem login, senha provisória, conta desativada, `x-account-name` trocado (`409`); conta B nunca vê token, configuração, rascunhos, registros nem marcas da conta A, **administrador também recebe 404 e não vê token**; erros sem token, prompt, texto, nome ou número (sentinelas) (FR-016, SC-002, SC-005, US1.4, US4.5)

**Verificação da fase**: `pnpm verify`, `pnpm test:storage` (código 0).

## Phase 6: US6, US4, US7 - contatos manuais, rascunhos, registro, retenção e atualização (complexidade: média-alta; usa Docker em test:storage)

**Teste independente**: marca por número sobrevive à selagem e some com o último contato; rascunhos e registros seguem a retenção.

- [ ] T026 [US6] Teste e código de `PUT/DELETE /api/inbox/contacts/{id}/manual`, `manual` na lista de contatos e de conversas, filtro `manual=true` (`features/inbox`, `storage/agent-repository.ts`, `contact_mark` por número, R7): marcar e desmarcar idempotente, só contato de conversa individual da conexão (grupo e inexistente → `404`), `bumpRuleVersion` na mesma transação; marca vale da próxima avaliação; sobrevive à selagem e vale para o contato novo do mesmo número: `apps/backend/test/agent-manual.test.ts`, `test-storage/agent-manual.test.ts` (FR-013, US6.1, US6.3, US6.4)
- [ ] T027 [US6] [US7] Retenção: `storage/inbox-purge.ts` apaga a marca quando nenhum contato do número resta; `DELETE /api/inbox/history` apaga marcas e (por cascata) rascunhos e registros; execução cai com a mensagem de gatilho e execução em andamento cuja mensagem foi apagada termina `cancelled` sem envio; `pnpm check:retention` real sem resíduo: `apps/backend/test-storage/agent-retention.test.ts` (inclui a selagem: registros selados ilegíveis) (FR-013, FR-015, SC-006, US6.2, US7.2, Edge Cases)
- [ ] T028 [US4] Teste e código de `GET /api/agent/drafts`, `POST .../approve` e `POST .../reject` (`features/agent/agent.controller.ts`): lista só rascunhos `draft` da conexão; aprovar (texto opcional de 1 a 4.096), rejeitar, duplo clique, rascunho rejeitado/expirado/obsoleto/outro `409 DRAFT_NOT_AVAILABLE` com nada enviado; erros da 005 (`SESSION_NOT_CONNECTED`, `SEND_RATE_LIMIT`) repassados sem causa interna: `apps/backend/test/agent-drafts.test.ts` (US4.2 a US4.5, FR-011)
- [ ] T029 [US7] Teste e código de `GET /api/agent/runs` e do contador `pendingCount` (resultado por gatilho: enviada, aguardando, aprovada, rejeitada, expirada, obsoleta, ignorada com motivo, falha com motivo; sem texto, sem token); paginação por cursor; leitura exige selo vigente: `apps/backend/test/agent-runs.test.ts`, `test-storage/agent-runs.test.ts` (FR-016, US7.1)
- [ ] T030 [US7] Atualização a partir da 005 em `apps/backend/test-storage/agent-upgrade.test.ts`: banco da etapa 5 com contas, conexões, mensagens e contatos → etapa 6 preserva tudo, nenhum agente ligado, `origin` antigo intacto, nova coleta continua (FR-017, US7.4)

**Verificação da fase**: `pnpm verify`, `pnpm test:storage` (código 0).

## Phase 7: US1, US5 - interface: base, provedores, configuração e aceite (complexidade: média-alta; sem Docker)

**Teste independente**: testes de componente com API simulada e, no fim, `pnpm verify`.

- [ ] T031 [US1] `apps/web/src/features/agent/api.ts` (rotas de contracts/http-api.md, `x-account-name`), `AgentPanel.tsx` com abas por estado local, cartão "Agente" no `Workspace`, catálogos en e es (textos da tela, códigos de erro novos, estados e motivos) e teste de completude de idiomas existente estendido (FR-019); teste do painel com API simulada
- [ ] T032 [US1] Aba Provedores (`Providers.tsx`): campo de token que nunca é preenchido de volta, máscara, substituir e remover, aviso "chave ausente" quando `available = false`, estado `unreadable`, mensagens de recusa sem token; teste de que o valor digitado some do estado ao salvar e nunca aparece no DOM depois (US1.1 a US1.3)
- [ ] T033 [US5] Aba Configuração (`Settings.tsx`): modelo (sugestão por provedor), provedor, modo (aprovação padrão), prompt com contador de 4.000, editor de horários por dia (até 3 faixas, fuso IANA com busca, validação igual à do backend), estado ligado ou pausado e motivo; teste dos caminhos inválidos (US5.1 a US5.3)
- [ ] T034 [US1] [US7] Aviso de privacidade do agente e fluxo de ligar (`AgentNotice.tsx`): texto do FR-014 (dados, prompt, provedor, finalidade, custo e token da dona, resposta em nome dela, aviso de cancelamento durante a chamada), aceite versionado, faixa de pausa com botão "retomar", mudança de versão exige novo aceite; teste do fluxo (FR-014, US7.3)

**Verificação da fase**: `pnpm verify` (código 0).

## Phase 8: US4, US6, US7 - interface: pendentes, registro, contatos manuais e navegador (complexidade: média-alta; usa navegador)

**Teste independente**: fluxo completo no navegador com backend simulado.

- [ ] T035 [US4] Aba Pendentes (`Drafts.tsx`): lista, texto editável (1 a 4.096), aprovar, rejeitar, bloqueio de duplo clique, mensagens de `DRAFT_NOT_AVAILABLE`, consulta de 10 s com a aba aberta; teste de componente (US4.1 a US4.4)
- [ ] T036 [US7] Aba Registro (`Runs.tsx`): resultado por gatilho com rótulos en e es, sem texto nem token, paginação; teste de componente (US7.1)
- [ ] T037 [US6] Marca "resposta manual" na lista de contatos (com filtro) e no cabeçalho da conversa individual (`features/inbox/Contacts.tsx`, `Thread.tsx`); grupos sem controle; teste de componente (US6.1, US6.3, US6.4)
- [ ] T038 [US1] [US4] [US6] Navegador (`pnpm test:browser`): token → aceite → ligar → rascunho → editar e aprovar; marcar manual; 320 a 1920 px; en e es; tokens de cor; nenhum token em armazenamento local, URL ou DOM; teste em `apps/web/browser/agent.spec.ts` no padrão da 005 (FR-019, SC-002)

**Verificação da fase**: `pnpm verify`, `pnpm test:browser` (código 0).

## Phase 9: Documentação (FR-020) (complexidade: média; mecânica, sem Docker)

- [ ] T039 `README.md`: tela do agente, `AI_TOKEN_KEY` (como gerar, só no backend, trocar invalida os tokens, ausência desliga a função), dados enviados ao provedor, tetos, limites declarados (sem simulador, uso e custo, RAG)
- [ ] T040 `docs/architecture.md` (comunicação backend-provedor, dados enviados, origem "agente", três checagens), `docs/glossary.md` (agente, gatilho, rascunho, contato manual, janela, marco de ativação), `docs/roadmap.md` (006 concluída)
- [ ] T041 `docs/decisoes.md`: decisões do plan e da implementação (chave opcional no boot; marca por número; contexto só de texto; `rule_version`; agendamento por tabela; sem mudança de modo invalidando rascunho); `infra/test/docs.test.mjs` com os termos obrigatórios
- [ ] T042 `docs/validacao-final.md` (sem marcar o que exige pessoa): prova com provedor real e token real (Anthropic e OpenAI), prova de envio com número real, adição de `AI_TOKEN_KEY` ao `.env` existente, revisão de textos en e es, **base legal e revisão jurídica (LGPD) como pendência da 008**

**Verificação da fase**: `node --test infra/test` e `pnpm verify` (código 0).

## Phase 10: Cenários reais e atualização (complexidade: alta; usa Docker)

- [ ] T043 `infra/verify/compose.agent.yaml` com serviço de provedor simulado (Anthropic e OpenAI) e cenário `infra/verify/scenarios/agente.mjs`: token válido e recusado, cifra comprovada no banco real (nenhuma coluna contém a sentinela), rascunho aprovado, automático, grupo, manual e fora da janela sem chamada ao simulado (SC-001, SC-002, SC-004)
- [ ] T044 Cenário `atualizacao-005.mjs` com o código real do merge da 005 (padrão `atualizacao-004.mjs`): dados preservados, agente desligado, função de token indica "chave ausente" sem `AI_TOKEN_KEY` e funciona depois dela (US7.4)
- [ ] T045 Varredura de logs de `appdb`, `backend`, `web`, `evolution` e `postgres` com sentinelas de token, prompt, texto, nome e número, inclusive com erros forçados do provedor simulado (`auth`, `quota`, `timeout`, resposta inválida); `check:secrets` com `AI_TOKEN_KEY` (SC-002, SC-007)
- [ ] T046 `pnpm check:retention` real depois do cenário, `agent-limits-concurrency` e `agent-race-matrix` dentro de `test:storage`; registrar o resultado de cada um em `docs/validacao-final.md` (SC-001, SC-006, SC-008)

**Verificação da fase**: `pnpm test:environment` (código 0).

## Phase 11: Entrega (complexidade: média; mecânica)

- [ ] T047 `pnpm verify:real` em código 0 no commit final; atualizar `docs/validacao-final.md` com o resultado e o commit
- [ ] T048 Relatório da feature em `reports/` (padrão da 005) e marcar tarefas

## Dependencies

Fases em ordem: 1 → 2 → ... → 11. Dentro da fase, o teste vem antes da implementação que ele cobre (T009 e T010
antes de T011). Fase 3 depende do serializador (2). O provedor simulado em memória nasce em `fake-agent.ts` (T014); a T020 o
consolida em `fake-ai-provider.ts` e os testes da fase 3 passam a importá-lo de lá.

## Cobertura (analyze)

| Requisito | Tarefas |
|---|---|
| FR-001, FR-002 | T002, T003, T017 a T019, T022, T032 |
| FR-003 | T023 |
| FR-004 | T005, T024, T033 |
| FR-005 | T008, T009, T010, T011 |
| FR-006 | T009 a T011, T015 |
| FR-007 | T012, T014 |
| FR-008 | T016, T017, T020 |
| FR-009 | T014, T017 |
| FR-010, FR-011 | T015, T028, T035 |
| FR-012 | T009, T011 |
| FR-013 | T026, T027, T037 |
| FR-014 | T024, T034 |
| FR-015 | T027 |
| FR-016 | T025, T029 |
| FR-017 | T004, T005, T030, T044 |
| FR-018 | T017 a T020, regra geral |
| FR-019 | T031, T038 |
| FR-020 | T039 a T041 |
| FR-021 | T012, T013, T024 |
| FR-022 | T013, T015 |
| US1.1 a US1.5 | T022, T023, T025, T032, T038 |
| US2.1 a US2.7 | T008 a T011, T012, T024 |
| US3.1 a US3.6 | T009, T012, T014, T015 |
| US4.1 a US4.5 | T013, T015, T025, T028, T035 |
| US5.1 a US5.4 | T008, T016, T024, T033 |
| US6.1 a US6.4 | T026, T027, T037 |
| US7.1 a US7.4 | T029, T030, T034, T036, T044 |
| SC-001 | T009, T010, T043, T046 |
| SC-002 | T002, T017, T022, T025, T043, T045 |
| SC-003 | T012, T015 |
| SC-004 | T015, T043 |
| SC-005 | T025 |
| SC-006 | T006, T007, T027, T046 |
| SC-007 | T014, T017, T045 |
| SC-008 | T009, T046 |
| Notas do Auditor/PO | chave de cifra: R1, T002, T003; serializador e concorrência (SC-001, SC-008): R2, R3, T009 a T011; três checagens em testes distintos: T009 (1), T010 (2 e 3); provedores simulados: T017 a T020, T043; base legal LGPD na 008: T042 |
