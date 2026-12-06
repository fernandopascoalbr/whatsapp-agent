---
description: "Tarefas da feature 005-inbox"
---

# Tasks: Caixa de entrada

**Input**: `specs/005-inbox/` (spec, plan, research, data-model, contracts, quickstart)

**Tests**: obrigatórios (constitution IV). Escrever o teste antes e vê-lo falhar.

## Regras para toda tarefa

- Uma fase por vez, na ordem, com um agente novo por fase. Ler o plan, o research (R citados), o
  data-model, o contrato citado e os arquivos da fase. Terminar com a **verificação da fase** em código 0,
  marcar as tarefas e fazer commit (sem push).
- Trabalhar somente no worktree de `feat/005-inbox`. Não alterar `.claude/`,
  `.specify/memory/constitution.md` nem `CLAUDE.md`. Não ler nem copiar arquivos `.env`.
- Dados sempre sintéticos, com sentinelas (`SENTINELA-...`) conferidas em logs, erros, URLs e respostas
  alheias. Nenhuma dependência nova: precisando de uma, parar e registrar em `docs/decisoes.md`.
- Concorrência por pausas injetadas (research R9) e retenção manual nos falsos, nunca por espera de
  tempo. Relógio sempre injetado (`now`), nunca `now()` do banco em regra de leitura ou descarte.
- Nenhum `FROM message`, `FROM conversation`, `FROM contact` ou `FROM image_file` fora de
  `storage/inbox-*.ts`.
- Docker: antes de build, ao menos 1,5 GB livres. Nenhum ambiente manual: só os projetos descartáveis
  dos scripts. Nunca tocar volumes `whatsapp-agent_*`, nunca `env:clean` ou `docker ... prune`.
- Complexidade indica o esforço do agente da fase; fase "alta" não acumula outra tarefa.

## Phase 1: Foundational - estrutura, leitores de entrada e check:retention (complexidade: média; usa Docker em test:storage)

**Teste independente**: etapa 5 sobre dados da 004; parser e leitor de cabeçalho puros; `check:retention` reprova o indevido.

- [X] T001 `pnpm install --frozen-lockfile && pnpm verify` como linha de base
- [X] T002 [US6] Testes em `apps/backend/test-storage/inbox-schema.test.ts` (e versões nos demais `test-storage/*.test.ts`): etapa 5 sobre dados da etapa 4 (administrador, conta comum, conexões, avisos): contagens iguais, conexões com 30 dias, sem aceite e sem `collect_from`, `seal` 0; falha na etapa não altera nada e a repetição não duplica; `CHECK` de retenção (0 e 181 recusados); unicidade de contato, conversa, mensagem e chave de envio inclui `seal` (mesmo valor em selos diferentes convive); `image_file` cascateia ao apagar a mensagem (FR-019, US6.1, US6.2)
- [X] T003 [US6] Criar `apps/backend/src/storage/migrations/0005-create-inbox.ts` (data-model, "Etapa 5"), ligar em `migrations/index.ts`; `apps/backend/src/storage/inbox.ts` só com os tipos; ajustar `apps/backend/test/migrations.test.ts`, `postgres-storage.test.ts`, `fake-pg.ts`. Teste: T002
- [X] T004 [US5] Teste e código de `apps/backend/src/features/inbox/image-header.ts` (research R7): JPEG (`SOF0` a `SOF15`, sem `C4`/`C8`/`CC`), PNG (`IHDR`), WebP `VP8 `/`VP8L`/`VP8X`, animado por bit ou `ANIM`/`ANMF`; recusa tipo declarado diferente, assinatura inválida, cabeçalho truncado ou marcador ausente, acima de 4.096 x 4.096; só lê o início, sem decodificar. Imagens construídas byte a byte no teste: `apps/backend/test/image-header.test.ts` (US5.5, FR-014)
- [X] T005 [US1] Teste e código de `apps/backend/src/features/inbox/message-notice.ts` (contracts/evolution.md "Evolution → backend"): `InboundMessage` para texto (`conversation` e `extendedTextMessage`), cada tipo de mídia, tipo não tratado (reação, enquete, edição → marcador), ignorados (status, canais, protocolo, `@lid` sem alternativa) contados e não guardados, grupo (autor), estrutura inválida (sem `key.id`, sem horário numérico, `message` não objeto) → recusa, texto de 65.537 caracteres truncado com marca, imagem (usa `image-header.ts`) com `base64` ausente → `not_delivered`, maior que 2 MB antes de decodificar → `too_large`, WebP animado ou `stickerMessage` → figurinha sem arquivo; nome do contato só de mensagem recebida; nenhum erro lançado cita conteúdo: `apps/backend/test/message-notice.test.ts` (US1, US5, FR-001, FR-014, FR-015)
- [X] T006 [US6] Casos negativos primeiro em `infra/test/check-retention.test.mjs`, com a saída do banco simulada: tabela fora do declarado (`public.message_body`), coluna fora (`public.message.extra`), índice extra, `origin` ou `kind` inválido, `retention_days` fora de 1 a 180, linha com `at` mais antiga que o prazo da conexão mais 1 hora (e a de 59 minutos passa), conversa sem mensagem, contato sem conversa, versão de etapa desconhecida; positivo: estrutura declarada com conteúdo dentro do prazo; saída nunca imprime valores (US6.3, SC-005, Auditor 6)
- [X] T007 [US6] Implementar em `infra/scripts/check-retention.mjs`: etapa 5 em `MIGRATIONS`, tabelas, índices e colunas novas em `DECLARED`, consultas e `VALIDATED` conforme R11, funções puras exportadas (`inventoryProblems`, `rowProblems`) e as consultas exportadas para o teste real. Teste: T006
- [X] T008 [US6] Teste em `apps/backend/test-storage/retention-check.test.ts`: contra o PostgreSQL real, o inventário da estrutura migrada passa em `inventoryProblems`; criar tabela e coluna extras reprova; linhas inseridas com `at` simulado no passado (59 min e 61 min além do prazo) reprovam só a segunda; órfãos reprovam (SC-005, US3.2, Auditor 6)

**Verificação**: `pnpm verify && pnpm test:storage`

## Phase 2: US1, US2 - coleta no armazenamento, com travas (complexidade: alta; usa Docker em test:storage)

**Teste independente**: no PostgreSQL real, avisos sintéticos entram só com a coleta ativa; mudanças concorrentes são serializadas por pausas injetadas.

- [X] T009 [US1] Testes em `apps/backend/test-storage/inbox-collect.test.ts` (data-model "Coleta ativa" e "Transações"): sem aceite, versão antiga, `ending`, `creating`, `operator` sem dono, conta desativada, horário bruto anterior a `collect_from`: só contam; coleta ativa guarda; repetição não duplica nem reconta; duas simultâneas do mesmo contato novo → um contato e uma conversa; grupo sem contato; `at` = menor entre bruto e chegada; imagem guardada, `too_large`, `quota` (200 MB somados, inclusive selados), motivo sem perder texto; marcador de tipo; armazenamento fora → erro, nada contado; lista de colunas da mensagem não contém o que o aviso traz além do declarado (FR-001 a FR-003, FR-014, FR-015, SC-004)
- [X] T010 [US2] Testes de intercalação em `apps/backend/test-storage/inbox-race.test.ts` com `hooks` (R9): coleta pausada em `collect:locked` x desativação (US2.8: guardada antes ou descartada, nunca depois), nos dois sentidos; coleta x `beginEnding`, x novo `beginLink`, x aceite; a espera é detectada em `pg_stat_activity`, nunca por tempo; conferir que a ordem de travas (conta, acesso, conexão) não gera impasse com `replacePassword` e `lockAccess` em paralelo (Auditor 2, FR-001)
- [X] T011 [US1] Implementar `apps/backend/src/storage/inbox-sql.ts` (fragmentos), `inbox-ingest.ts` e a extensão de `recordNotice` em `storage.ts`, `notices-repository.ts`, `postgres-storage.ts` (retorno `{ counted, stored, needsGroupName }`; `Dependencies.hooks`). Testes: T009, T010
- [X] T012 [US2] `setActive(id, true, now)` grava `collect_from`; `beginLink(..., accept?)` grava `collect_from` e, se vier a versão vigente, o aceite, na mesma transação do vínculo; testes em `apps/backend/test-storage/accounts.test.ts` e `connections.test.ts` (reativação, aceite junto, vínculo recusado não aceita) (FR-004, FR-011)
- [X] T013 [US1] Atualizar os falsos: novo `apps/backend/test/fake-inbox.ts` (ingestão com as mesmas regras, sem travas), `fake-storage.ts`, `fake-connections.ts`, `fake-accounts.ts`; teste de paridade `apps/backend/test/fake-inbox.test.ts` com os casos de T009 que não dependem de travas

**Verificação**: `pnpm verify && pnpm test:storage`

## Phase 3: US1, US6 - do aviso à coleta, aceite e Evolution (complexidade: média-alta)

**Teste independente**: com a integração falsa, avisos sintéticos viram conversas; a dona aceita; limites e privacidade de erros.

- [X] T014 [US1] Testes em `apps/backend/test/inbox-ingest.test.ts` (pela API, armazenamento falso): US1.1 a US1.3 e US1.6 a US1.10; corpo de 24 MB aceito e acima `413` sem guardar nem contar e o aviso seguinte funciona; `data` inválida `400`; instância sem vínculo `404`; imagem de 2 MB guardada e demais motivos; nome do grupo obtido depois, falha de `findGroupInfos` ignorada, renovado só se faltar ou passar de 1 hora; `503` sem guardar nem contar (FR-001 a FR-003, FR-014, FR-018, SC-001, SC-004)
- [X] T015 [US1] Testes em `apps/backend/test/session.test.ts`: `createInstance` envia `groupsIgnore: false` e `webhook.base64: true`; `groupSubject` lê só `subject`, prazo de 3 s, resposta fora do formato sem nome; respostas nunca repassadas. Ajustar `apps/backend/test/fake-evolution.ts` (captura do corpo de criação, `findGroupInfos`, `sendText` já com retenção) (contracts/evolution.md)
- [X] T016 [US1] Implementar em `apps/backend/src/integrations/evolution/evolution-client.ts` e `index.ts` (criação, `groupSubject`, `TIMEOUTS`); `apps/backend/src/app.ts` com limite de 24 MB só na rota do aviso (R2). Testes: T014, T015
- [X] T017 [US1] Implementar `apps/backend/src/features/inbox/{policy.ts,inbox-ingest.service.ts,inbox.module.ts,index.ts}`, ligar em `features/notices/webhook.controller.ts` (interpretar, conferir a imagem, coletar, nome do grupo) e `features/connections/connections.service.ts` (`receiveNotice` com a mensagem); registrar em `app.module.ts`. Teste: T014
- [X] T018 [US1] Testes em `apps/backend/test/inbox-accept.test.ts` e `connections.test.ts`: `GET /api/inbox` (estado sem aceite, aceito, pausa por versão nova, `operator` sem dono), `POST /api/inbox/accept` (versão vigente `204`, outra `409`, acesso encerrado `401`), pareamento com `inboxVersion` grava o aceite e sem ele não; conexão existente sem aceite não coleta e coleta depois do aceite só o que chegar depois (US1.10, FR-004, US6.1)
- [X] T019 [US1] Implementar `apps/backend/src/features/inbox/{inbox.controller.ts,inbox.service.ts}` (configurações e aceite), corpo opcional em `features/session/whatsapp.controller.ts` e `connections.service.ts` (`pair`). Teste: T018
- [X] T020 [US2] Teste em `apps/backend/test/safe-errors.test.ts`: com sentinelas em texto, nome, número, grupo e imagem, após ingestão, repetição, `400`, `413`, `404`, `503` e falha de gravação, 0 ocorrências em saída padrão, erros, respostas (inclusive a outras contas) e URLs (FR-017, SC-007 sem Docker)

**Verificação**: `pnpm verify && pnpm test:storage`

## Phase 4: US1, US3 - leitura, retenção, apagamento e desempenho (complexidade: alta; usa Docker em test:storage)

**Teste independente**: duas contas com conteúdo sintético; relógio simulado; 50.000 mensagens.

- [X] T021 [US1] Testes em `apps/backend/test-storage/inbox-read.test.ts`: conversas da mais recente para a mais antiga com última mensagem, mensagens por horário e cursor (fora de ordem), contatos só de conversa individual, mídias com filtro de tipo, imagem só por `image`, isolamento entre duas contas em todas as leituras (identificador alheio = ausente), vencido ilegível na hora com `now` simulado, linha com `seal` diferente invisível por identificador conhecido, lista nunca lê `image_file` (plano ou fonte), varredura do código reprova `FROM message` fora de `inbox-*.ts` (US1.4 a US1.8, US2.1, US3.2, FR-005, FR-006)
- [X] T022 [US3] Testes em `apps/backend/test-storage/inbox-purge.test.ts`: apagamento por prazo em lotes de 1.000 com `now` simulado (mensagens, imagens, conversas e contatos sem mensagem, selado também); redução apaga o que passou do novo prazo e aumento não recupera; `erase_seal` apaga tudo, selado ou não, e preserva conexão, retenção, aceite e avisos; coleta pausada em `collect:locked` x descarte e x `PUT retention`/apagar tudo (FR-023: mensagem depois segue o novo prazo; conversa em uso não é apagada); chave de envio de 24 h anulada; `sending` esquecida vira `unconfirmed`; armazenamento fora e volta (US3.1 a US3.7, FR-012, FR-013, FR-022, FR-023, SC-005)
- [X] T023 [US1] Implementar `storage/inbox-repository.ts` (leituras, `accept`, `setRetention`, `erase`) e `inbox-purge.ts`; completar `inbox-sql.ts`, `storage.ts`, `postgres-storage.ts` (`inbox: InboxStore`). Testes: T021, T022
- [X] T024 [US2] Testes em `apps/backend/test/inbox-routes.test.ts`, `isolation.test.ts`, `authorization.test.ts`: cada rota de `contracts/http-api.md` (leitura, retenção, apagar tudo, imagem) sem login, expirado, senha provisória, conta desativada, `x-account-name` ausente ou divergente `409`; duas contas e administrador: 404 igual para item inexistente e alheio, listas e contagens sem item alheio, administrador lê 0 itens de conta comum; identificador não UUID `404`; prazo de 1 a 180 (0, 181, 1,5, texto recusados sem alterar); redução e apagar tudo exigem confirmação; imagem com `Content-Type` detectado, `nosniff`, CSP e `no-store`, nunca de outra conta (US2.1, US2.2, US3.1, US5.1, FR-005, FR-014, SC-002)
- [X] T025 [US1] Implementar rotas e serviço em `features/inbox/{inbox.controller.ts,inbox.service.ts}`, `features/inbox/purge.service.ts` (60 s e na subida; início e parada em `apps/backend/src/main.ts`) e a leitura de `fake-inbox.ts`. Teste: T024
- [X] T026 [US1] Teste de escala em `apps/backend/test-storage/inbox-scale.test.ts`: 50.000 mensagens de uma conexão em cerca de 500 conversas e 200 imagens de 100 KB (inseridas por SQL em lote, fora da coleta); primeira página de conversas e de mensagens da maior conversa em até 2 s cada, medida pela rota do serviço, e `EXPLAIN` sem varredura sequencial de `message` na lista; roda no `test:storage` (SC-010, N1 da reauditoria)

**Verificação**: `pnpm verify && pnpm test:storage`

## Phase 5: US2 - selagem na redefinição e desativação (complexidade: alta; usa Docker em test:storage)

**Teste independente**: conta com conteúdo, redefinição, falha injetada, intercalações, desativação.

- [X] T027 [US2] Testes em `apps/backend/test-storage/inbox-seal.test.ts`: redefinir sela (`seal + 1`, `sealed_at`) e nenhuma leitura devolve o anterior, inclusive por identificador conhecido; **falha injetada em `seal:before-commit`** desfaz selagem e senha (senha antiga, `seal` igual, conteúdo legível); acesso do administrador vencido não sela; recusa da 004 não sela; coleta pausada em `collect:locked` x redefinição e redefinição pausada em `seal:locked` x coleta, nos dois sentidos: a mensagem fica selada ou não é guardada (US2.5); conteúdo novo convive com o selado (mesmo contato e mensagem); selado sai pelo prazo; troca da própria senha e `replacePassword` sem `sealAt` (recuperação) não selam; conta sem conteúdo ou sem conexão responde igual (Auditor 1, US2.3 a US2.5, US2.10, FR-009)
- [X] T028 [US2] Implementar `replacePassword(..., { token, now, sealAt })` em `storage/accounts.ts` e `accounts-repository.ts` (incremento na mesma transação, pontos de pausa) e ler `sealed_at` em `settings`. Teste: T027
- [X] T029 [US2] Testes em `apps/backend/test/management.test.ts` e `concurrency.test.ts` (armazenamento falso): resposta, status e corpo iguais com e sem conteúdo e sem vínculo (US2.4); **estado final de US2.9** (vínculo encerrado e não desfeito, senha antiga entra e lê o conteúdo, `GET /api/inbox` sem coleta, novo pareamento com `inboxVersion` retoma a coleta só do que chegar depois) para acesso do administrador vencido e armazenamento caindo depois do encerramento; avisos (tipo, horário, quantidade) visíveis depois (US2.6, FR-010); a tela recebe a data da redefinição e a caixa começa vazia (US2.3); troca da própria senha e `admin:recover` não selam (US2.10)
- [X] T030 [US2] Passar `sealAt` em `features/connections/connections.service.ts` (`replacePassword`) e `features/accounts/management.service.ts`; garantir que `terminal.ts`/recuperação e `access.service.ts` (troca) não o passam; atualizar `fake-accounts.ts` e `fake-inbox.ts` (selo). Teste: T029
- [X] T031 [US2] Testes em `apps/backend/test/inbox-routes.test.ts`: conta desativada não lê (acesso encerrado), reativada volta a ler o conteúdo guardado antes e só coleta o posterior à reativação; aviso de conta desativada só conta (US2.7, FR-011, SC-004)

**Verificação**: `pnpm verify && pnpm test:storage`

## Phase 6: US4 - resposta manual (complexidade: alta)

**Teste independente**: integração falsa que confirma, recusa, não responde ou retém.

- [X] T032 [US4] Testes em `apps/backend/test-storage/inbox-send.test.ts`: dois `beginSend` simultâneos com a mesma chave → uma linha e um só vencedor; mesma chave e texto diferente reconhecida; chave igual em `seal` novo é nova; `failed` reenvia uma vez (condicionado ao estado); `finishSend` com aviso `fromMe` já guardado funde numa linha, aviso depois não duplica; `finishSend` com selo ou vínculo mudado apaga a linha (`dropped`); aviso `fromMe` de texto igual adota a `unconfirmed` mais antiga de até 10 minutos; chave some ao apagar tudo e ao vencer 24 h (R8, FR-008, US4.4, US4.5, US4.7)
- [X] T033 [US4] Implementar `storage/inbox-send-repository.ts` e as extensões de `inbox-ingest.ts` (adoção, conflito por identificador). Teste: T032
- [X] T034 [US4] Testes em `apps/backend/test/inbox-send.test.ts` (integração e armazenamento falsos): US4.1 (`sending` até a confirmação, depois `sent`), US4.2 (grupo `403` sem acionar), US4.3 (`failed` com causa estável, retentativa), US4.4 (prazo esgotado `unconfirmed`, sem reenvio, aviso posterior o confirma), US4.5 (clique duplo: uma chamada à integração, uma mensagem), US4.6 (vínculo não conectado, senha provisória, desativada, vazio, 4.097 caracteres, 21º envio no minuto com relógio injetado; recusa por validação não conta e recusa por limite conta; repetição de chave não conta), conversa inexistente ou alheia `404`; soma dos prazos do envio no máximo 40 s (FR-008, SC-006)
- [X] T035 [US4] Implementar `sendText` em `evolution-client.ts` (`TIMEOUTS.send` 20 s, só `key.id` lido) e no `fake-evolution.ts` (retém, responde, falha, silencia); teste do cliente em `session.test.ts`
- [X] T036 [US4] Implementar `features/inbox/{send.service.ts,send-limiter.ts}` e a rota `POST /api/inbox/conversations/{id}/messages`; completar `fake-inbox.ts`. Testes: T034
- [ ] T037 [US4] Testes de efeito atrasado em `apps/backend/test/delayed.test.ts`: envio retido, acesso encerrado, vínculo substituído e senha redefinida (selo) antes da resposta: a mensagem não é guardada em caixa selada nem em vínculo posterior, e a resposta ao pedido é a regra da 004 (US4.7, FR-019 da 004)

**Verificação**: `pnpm verify && pnpm test:storage`

## Phase 7: US1, US5 - interface: aceite, conversas, contatos e mídias (complexidade: média-alta)

**Teste independente**: na web com backend falso, a dona aceita, lê e vê imagens.

- [ ] T038 [US1] Testes em `apps/web/test/inbox.test.tsx` e `fake-backend.ts` no contrato novo: sem aceite ou versão antiga só informação e botão, sem lista; aceitar libera; lista de conversas e abertura, mensagens por partes (mais antigas sob pedido), marcadores (tipo não suportado, imagem não guardada com motivo, enviada pelo celular, nome do autor no grupo, sem campo de resposta em grupo), contato sem nome mostra o número, consulta a cada 10 s e atualização em até 10 s, conversa que some mostra "indisponível" sem erro, troca de conta descarta tudo (`ACCOUNT_CHANGED`) (US1.1 a US1.10, FR-006, FR-007)
- [ ] T039 [US5] Testes em `apps/web/test/inbox-media.test.tsx`: tela de mídias com filtro por tipo e atalho para a conversa; imagem buscada com `x-account-name` e exibida por URL de objeto (revogada ao sair); nenhum `<img src>` com caminho direto; tipos sem arquivo mostram tipo, tamanho e legenda (US5.1 a US5.4)
- [ ] T040 [US1] Implementar `apps/web/src/shared/api/http.ts` (busca binária com nome da conta), `apps/web/src/features/inbox/{api.ts,InboxPanel.tsx,AcceptNotice.tsx,ConversationList.tsx,Thread.tsx,Contacts.tsx,Media.tsx,index.ts}`; ligar em `app/Workspace.tsx`. Testes: T038, T039
- [ ] T041 [US1] Textos novos em `apps/web/src/shared/i18n/messages/{en,es}.ts` (inclui os códigos de erro novos, motivos de imagem e tipos); atualizar `test/catalog.test.ts`, `pseudo-locale.test.tsx` e `literals.test.ts` (FR-020, SC-008)

**Verificação**: `pnpm verify`

## Phase 8: US2, US3, US4 - interface: resposta, ajustes, pareamento e navegador (complexidade: média-alta)

- [ ] T042 [US4] Testes em `apps/web/test/inbox-send.test.tsx`: campo só em conversa individual e com vínculo conectado; "enviando", "enviada", "não enviada" com causa traduzida e nova tentativa com a mesma chave, "sem confirmação" sem nova tentativa automática; clique duplo envia uma vez (uma chave por envio); texto vazio ou acima de 4.096 não envia; limite e `SEND_KEY_REUSED` traduzidos; prazo de 45 s (US4.1 a US4.6)
- [ ] T043 [US4] Implementar `features/inbox/{Composer.tsx}` e ajustes de `Thread.tsx`, `api.ts`. Teste: T042
- [ ] T044 [US3] Testes em `apps/web/test/inbox-settings.test.tsx`: retenção padrão 30 e valores de 1 a 180 (outros recusados na tela sem enviar); reduzir só após confirmação que diz o que será apagado, aumentar sem confirmação; apagar tudo com confirmação; data da última redefinição e aviso de histórico anterior indisponível; promessa de retenção com o limite dos identificadores em `evolution_instances` (US2.3, US3.1, US3.4, US3.5, FR-021)
- [ ] T045 [US3] Implementar `features/inbox/Settings.tsx`, aba em `InboxPanel.tsx`, textos en/es. Teste: T044
- [ ] T046 [US1] Testes em `apps/web/test/connections.test.tsx` e `access.test.tsx`: o aviso de privacidade do pareamento traz todos os itens de FR-004 e envia `inboxVersion`; o aviso de redefinição (004) menciona que o histórico existente, se houver, deixará de ser exibido; texto idêntico para qualquer conta comum (US2.4, FR-004)
- [ ] T047 [US1] Implementar em `features/session/{SessionPanel.tsx,api.ts}` e `features/accounts/AccountsPanel.tsx`; textos en/es. Teste: T046
- [ ] T048 [US1] Telas novas em `apps/web/browser/{fixtures.ts,layout.spec.ts,interaction.spec.ts}`: aceite, lista, conversa com campo, mídias, ajustes com confirmação (320 a 1920 px, teclado, alvos, tokens de cor). Verificar: `pnpm test:browser`

**Verificação**: `pnpm verify && pnpm test:browser`

## Phase 9: Documentação (FR-021) (complexidade: média; sem Docker)

- [ ] T049 Casos primeiro em `infra/test/docs.test.mjs` para cada documento abaixo (termos obrigatórios: retenção de 30 dias, selagem, "mensagens não são gravadas" substituído, limite do que `check:retention` não prova, `evolution_instances`, revisão jurídica/LGPD, resíduo físico, instâncias da 004 sem imagem nem grupo)
- [ ] T050 [P] `README.md`: o que a plataforma guarda, aceite, retenção, redefinição sela o histórico, atualizar a partir da 004, limite de instâncias antigas, comandos de teste novos
- [ ] T051 [P] `docs/architecture.md`: retenção (substitui "não são gravadas"), quem chama o quê, comunicações com conteúdo (tabela do plan), selagem, apagamento e o que `check:retention` NÃO prova (resíduo físico, `evolution_instances` até `pnpm env:clean` ou remover a instância, celular e WhatsApp); `docs/organization.md` (área `inbox`, regra do SQL de conteúdo)
- [ ] T052 [P] `docs/glossary.md` (caixa de entrada, selar, coleta, aceite, retenção, chave de envio, termos e textos en/es novos)
- [ ] T053 [P] `docs/whatsapp-pairing.md` (aceite no pareamento, limite das instâncias da 004, roteiro com mensagens reais) e `docs/validacao-final.md` (acrescentar, sem marcar: revisão jurídica e de base legal, por exemplo LGPD, de guardar conteúdo de terceiros (008); receber e responder com número real; retenção no uso real; histórico selado após redefinir conta real; revisão en/es; resíduo físico e identificadores em `evolution_instances`; grupos e imagens após novo pareamento; limpeza)
- [ ] T054 `docs/decisoes.md`: as decisões do plan já estão registradas pelo Tech Lead; acrescentar o que a implementação decidir e conferir a lista (selo por contador, imagem em `bytea`, cabeçalho próprio, 24 MB, base64 só em instâncias novas, nome do grupo por consulta, chave na linha, limite em memória, descarte de 60 s, adoção de `unconfirmed`)

**Verificação**: `pnpm verify`

## Phase 10: Cenários reais, atualização da 004 e entrega (complexidade: alta; usa Docker)

- [ ] T055 [US2] Em `infra/verify/scenarios/common.mjs`: sentinelas únicas por execução (texto, nome, número de 12 dígitos, grupo), emissor de aviso de mensagem (imagem pequena sintética inclusa), `expectCleanLogs(context, ...sentinelas)` varrendo `appdb`, `backend`, `web`, `evolution` e `postgres`, e a consulta de conteúdo pela API (SC-007, Auditor 3)
- [ ] T056 [US1] Novo `infra/verify/scenarios/caixa-de-entrada.mjs` (Evolution real, sem número; registrado em `environment.mjs` e `infra/test/verify-environment.test.mjs`): duas contas pareiam, aceitam e recebem mensagens sintéticas só nas próprias caixas; repetição não duplica; envio pela plataforma a instância não conectada (o texto atravessa a Evolution real e falha com causa estável) e nome de grupo sintético consultado na Evolution real; redefinir sela (a conta nova entra com a caixa vazia e o administrador não lê nada); desativar e reativar; apagar tudo; retenção reduzida e o descarte observado em até 90 s; erros forçados com sentinelas (duplicata por `psql` como `app_backend`, `appdb` parado → `503`, aviso malformado `400`, corpo de 25 MB `413`, instância sem vínculo `404`); `check:env`, `check:secrets` e `check:retention` pelo `expectCheck`; `expectCleanLogs` com as sentinelas (SC-007, SC-009, US2, US3)
- [ ] T057 [US6] Novo `infra/verify/scenarios/atualizacao-004.mjs` (origem: commit do merge da 004, `d8f0c81`, via `previousEnvironment`): administrador, conta comum, vínculo simulado e avisos; `env:up` sem editar o `.env`; mesmas contas, conexões, avisos e login; nenhuma conexão com coleta; aviso de mensagem só conta; aceite pela API e só o posterior é guardado; `check:retention` aprova; falha da integração não impede a atualização; volumes preservados (US6.1 a US6.3, FR-019)
- [ ] T058 [US6] Ajustar `infra/verify/scenarios/{common.mjs,novo.mjs,indisponibilidade.mjs,atualizacao*.mjs,conexoes.mjs}` e `infra/test/*.test.mjs` ao contrato novo (aviso com `data` sintética continua só contando; esperados da etapa 5 em `snapshot`); `docs/roadmap.md` (005 `concluída`, obrigação herdada resolvida) e conferência de `docs/validacao-final.md` (itens acrescentados, nenhum marcado)
- [ ] T059 `pnpm verify` e `pnpm test:storage` (inclui SC-010) com código 0, depois `pnpm verify:real` inteiro com código 0 (somente projetos descartáveis do `test:environment`; sem `.env`); resultados em `specs/005-inbox/quickstart.md`; conferir que nenhum projeto `whatsapp-agent-verify-*` nem `whatsapp-agent-storage-test` sobrou e `git status` sem `.env`

**Verificação**: `pnpm verify && pnpm verify:real`

## Dependencies

Fases em ordem: 1 → 2 → ... → 10. `[P]` marca arquivos independentes dentro da fase. Dentro da fase,
o teste vem antes da implementação que ele cobre.

## Cobertura (analyze)

| Requisito | Tarefas |
|---|---|
| FR-001, FR-002, FR-003 | T005, T009, T010, T011, T014 |
| FR-004 | T012, T018, T019, T046, T047 |
| FR-005 | T021, T024 |
| FR-006, FR-007 | T021, T024, T038, T025 |
| FR-008 | T032 a T037, T042, T043 |
| FR-009 | T027 a T030 |
| FR-010 | T029 |
| FR-011 | T012, T031 |
| FR-012, FR-013, FR-023 | T022, T023, T024, T044, T045 |
| FR-014 | T004, T009, T024, T039 |
| FR-015, FR-016 | T005, T003 (origem sem `CHECK`), T009 |
| FR-017 | T020, T055, T056 |
| FR-018 | T014, T009 |
| FR-019 | T002, T057 |
| FR-020 | T041, T045, T047, T048 |
| FR-021 | T006, T007, T049 a T054, T058 |
| FR-022 | T008, T022, T051 |
| US1.1 a US1.10 | T005, T009, T014, T018, T038 |
| US2.1, US2.2 | T021, T024 |
| US2.3, US2.4 | T027, T029, T044 |
| US2.5 | T027 |
| US2.6 | T029 |
| US2.7, US2.8 | T010, T031, T012 |
| US2.9 | T027 (atomicidade), T029 (estado final) |
| US2.10 | T027, T029 |
| US3.1 a US3.7 | T022, T024, T044 |
| US4.1 a US4.7 | T032, T034, T037, T042 |
| US5.1 a US5.5 | T004, T005, T009, T024, T039 |
| US6.1 a US6.3 | T002, T006, T008, T057 |
| SC-001, SC-002 | T014, T024, T056 |
| SC-003 | T027, T029, T056 |
| SC-004 | T009, T031 |
| SC-005 | T006, T008, T022 |
| SC-006 | T034 |
| SC-007 | T020, T055, T056 |
| SC-008 | T041, T053 (pendência humana) |
| SC-009 | T059 |
| SC-010 | T026 |
| Observações do Auditor | 1: T027 a T030; 2: T010, T022, T027; 3: T055, T056; 4: T004, T026, T009; 5: T032, T033; 6: T006 a T008; 7: T049 a T054 |
| Perguntas ao PO | entrega da imagem: research R1, T015 a T017; tamanho do aviso: R2, T014, T016; "sem intervalo": R4, T010, T027 |
