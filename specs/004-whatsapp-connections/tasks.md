---
description: "Tarefas da feature 004-whatsapp-connections"
---

# Tasks: Conexão de WhatsApp por conta

**Input**: `specs/004-whatsapp-connections/` (spec, plan, research, data-model, contracts, quickstart)

**Tests**: obrigatórios (constitution IV). Escrever o teste antes e vê-lo falhar.

## Regras para toda tarefa

- Uma fase por vez, na ordem, com um agente novo por fase. Ler o plan, o data-model ou contrato citado
  e os arquivos da fase. Terminar com a **verificação da fase** em código 0, marcar as tarefas e fazer
  commit (sem push).
- Trabalhar somente no worktree de `feat/004-whatsapp-connections`. Não alterar `.claude/`,
  `.specify/memory/constitution.md` nem `CLAUDE.md`. Não ler nem copiar arquivos `.env`.
- Dados sempre sintéticos (sentinelas), conferindo que não aparecem em log, resposta alheia ou
  armazenamento.
- Intercalações são forçadas por retenção manual na integração e no armazenamento falsos, nunca por
  espera de tempo.
- Docker: antes de build, ao menos 1,5 GB livres. Nenhum ambiente manual: só os projetos descartáveis
  dos scripts. Nunca tocar volumes `whatsapp-agent_*`, nunca `env:clean` ou `docker ... prune`.

## Phase 1: Foundational - conexões no armazenamento (complexidade: média-alta; usa Docker em test:storage)

**Teste independente**: etapa 4 e avisos por conexão, sem mudança visível para o administrador.

- [X] T001 `pnpm install --frozen-lockfile && pnpm verify` como linha de base
- [X] T002 [US3] Testes em `apps/backend/test-storage/connections.test.ts` (e ajuste da limpeza e das versões nos demais `test-storage/*.test.ts`), conforme data-model: etapa 4 sobre dados da 003 com administrador, só com avisos (sem administrador) e vazia (nenhuma linha); contagens iguais; falha na etapa não altera nada e a repetição não duplica; criar o administrador entrega a conexão sem dono ou cria a dele, inclusive em corrida com `adoptPreserved`; cada método de `ConnectionStore`; `beginLink`/`beginEnding` recusados com acesso encerrado, expirado ou de conta desativada; `beginLink` simultâneo da mesma conta deixa uma linha; `recordNotice` soma só em vínculo vigente (as quatro situações) e na conta certa, também em paralelo e com `clearLink` concorrente (SC-001, US3.1 a US3.3, US3.5)
- [X] T003 [US3] Criar `apps/backend/src/storage/connections.ts`, `connections-repository.ts` e `migrations/0004-create-connection.ts`; ligar em `migrations/index.ts`, `storage.ts`, `postgres-storage.ts`, `index.ts`, `notices-repository.ts` (avisos por conexão) e `accounts-repository.ts` (criação do administrador); ajustar as chamadas de `readNotices` e `recordNotice` em `apps/backend/test-storage/`. Teste: T002
- [X] T004 [US4] Testes em `apps/backend/test-storage/accounts.test.ts`: `changePassword` recusado após saída, expiração, desativação seguida de reativação e redefinição, sem apagar acesso algum, inclusive com saída concorrente retida por transação aberta; `replacePassword` com `requester` inválido não muda senha, acessos nem bloqueio e devolve `false`; sem `requester` (comando do administrador) inalterado; nenhum impasse com desativação concorrente (FR-012, US4.6)
- [X] T005 [US4] Implementar as condições em `apps/backend/src/storage/accounts.ts` e `accounts-repository.ts` (data-model "Regras de transação"); em `features/accounts/access.service.ts` passar o instante a `changePassword`. Teste: T004
- [ ] T006 [US4] Atualizar `apps/backend/test/fake-storage.ts`, `fake-accounts.ts`, `accounts.ts` (administrador semeado nasce com a conexão `operator`), novo `fake-connections.ts`, `fake-pg.ts`, `migrations.test.ts` e `postgres-storage.test.ts`; caso em `apps/backend/test/access.test.ts`: saída e expiração durante a conferência da senha atual → `401`, senha mantida (US4.6)
- [ ] T007 [US2] Testes e código do aviso por vínculo: `apps/backend/test/webhook.test.ts`, `features/notices/webhook.controller.ts` e `notices.controller.ts` (consulta pela conta do acesso): `instance` texto de até 64; sem vínculo vigente → `404` sem registro; `operator` com tabela vazia → adotado e contado (FR-007, US2.6; contracts/http-api.md). A sessão segue em `operator` nesta fase
- [ ] T008 [US3] Declarar etapa 4, tabela, índices, coluna e chave novas e os formatos (`link_name`, `link_state`, par nulo, no máximo uma sem dono) em `infra/scripts/check-retention.mjs`; casos em `infra/test/check-retention.test.mjs`, antes, com várias conexões e dado não declarado reprovado (FR-016)

**Verificação**: `pnpm verify && pnpm test:storage`

## Phase 2: US1 e US2 - parear, consultar e desconectar a própria conexão (complexidade: alta)

**Teste independente**: três contas sintéticas pareiam, consultam, recebem avisos e desconectam na integração falsa.

- [ ] T009 [US1] Reescrever `apps/backend/test/fake-evolution.ts` conforme contracts/evolution.md "Integração falsa" (instâncias por nome; `400`/`404` reais; listagem com campos pessoais sentinela; reter, responder, derrubar, executar depois) e testar o cliente em `apps/backend/test/session.test.ts`: chamadas por nome, `listInstances` devolve só nomes, confirmação de `delete` (`400` com estado `404` vale; com instância existente falha), prazo esgotado com `TIMEOUTS` reduzido
- [ ] T010 [US1] Implementar em `apps/backend/src/integrations/evolution/evolution-client.ts` e `index.ts`: métodos por nome, `listInstances`, `TIMEOUTS` exportado (plan "Trava e prazos"). Teste: T009
- [ ] T011 [US1] Testes em `apps/backend/test/connections.test.ts` (pela API): cenários US1.1 a US1.6; intenção `creating` gravada antes do `create` (integração retida, ler o armazenamento); nome `wa-<32 hex>` sem nome de conta; renovar reutiliza o nome; instância inexistente e `ending` criam nome novo; `operator` preservado é consultado, renovado e desconectado sem trocar de nome; desconectar sem vínculo; `delete` `400` não confirmado deixa `ending`; integração e armazenamento indisponíveis; avisos durante a criação retida são contados na conta certa e, após o abandono, recusados
- [ ] T012 [US1] Criar `apps/backend/src/features/connections/{index.ts,connections.module.ts,connections.service.ts,connection-locks.ts,link-names.ts}` (plan "Operações" e "Trava e prazos": conjunto pendente, trava por conta com espera máxima de 60 s, recebimento de aviso); usar em `features/session/whatsapp.controller.ts`, `session.module.ts`, `features/notices/webhook.controller.ts`; registrar em `app.module.ts`. Teste: T011
- [ ] T013 [US2] Testes em `apps/backend/test/authorization.test.ts` e novo `isolation.test.ts`: nível "conta ativa com senha definitiva" nas quatro rotas de WhatsApp; recusas sem login, expirado, encerrado e senha provisória (US1.7, US2.4) sem acionar a integração; cada operação entre duas contas comuns e o administrador, com tentativas de indicar outra conta por query, corpo e cabeçalho, sem dado alheio; gestão de contas sem informação de conexão; `/api/health` igual com zero, uma e várias conexões (US2.1 a US2.3, FR-005, FR-014, SC-001, SC-002)
- [ ] T014 [US2] Implementar o nível de acesso em `apps/backend/src/features/accounts/access.guard.ts` (e `index.ts`) e aplicar em `features/session` e `features/notices/notices.controller.ts`. Teste: T013
- [ ] T015 [US4] Testes de intercalação em `apps/backend/test/concurrency.test.ts`: US4.7 (parear e desconectar com acesso encerrado após o acionamento), US4.10 para parear e desconectar em espera (saída, expiração, desativação mesmo com reativação, recuperação), com e sem vínculo; US4.11; dois pareamentos simultâneos → um vínculo; parear contra desconectar; A retida não atrasa B; espera esgotada → `503` e nunca executa; falha do armazenamento no meio do pareamento não trava a conta; soma dos prazos por operação no máximo 55 s (FR-003, FR-018, FR-019, SC-004). Ajustar `features/connections` até passar

**Verificação**: `pnpm verify && pnpm test:storage`

## Phase 3: US4 - redefinição, efeito atrasado e resíduo (complexidade: alta)

**Teste independente**: com conta comum conectada na integração falsa, redefinir, abandonar pedidos e conferir o resíduo.

- [ ] T016 [US4] Testes em `apps/backend/test/management.test.ts`: US4.1, US4.3, US4.9 (cada recusa determinável não aciona), US4.12; vínculo removido pelo celular (`logout` `400`, `delete` `200`) e instância perdida (O7); conta sem vínculo com integração disponível, indisponível e com chave recusada; status e corpo idênticos com e sem vínculo para sucesso e cada recusa (O8); armazenamento caindo após o encerramento (vínculo encerrado, repetir conclui); desativar, reativar, trocar a própria senha e recuperar o administrador não mudam a conexão (US4.5, US4.8, FR-010, FR-011)
- [ ] T017 [US4] Testes em `apps/backend/test/concurrency.test.ts`: US4.4 com pareamento retido; O1 (encerramento confirmado, gravação da senha retida: pareamento da conta, antigo e de acesso aberto nesse intervalo, não aciona e recebe `401`); redefinição em espera com o acesso do administrador encerrado não aciona (O9, US4.10); encerrado após o acionamento segue até o fim, senha não gravada (US4.7, FR-012); US4.16
- [ ] T018 [US4] Implementar o encerramento para redefinição em `features/connections/connections.service.ts` e usá-lo em `features/accounts/management.service.ts` e `accounts.module.ts` (plan "Redefinição"), com a trava mantida até a senha gravada. Testes: T016, T017
- [ ] T019 [US4] Testes de efeito atrasado em `apps/backend/test/delayed.test.ts`: US4.13 (também recriando a aplicação sobre o mesmo armazenamento), US4.14, US4.15 (O5), US4.17, renovação abandonada, desconexão com resposta perdida e repetida; depois de cada execução atrasada o vínculo novo está intacto e SC-005 vale
- [ ] T020 [US4] Testes em `apps/backend/test/residue.test.ts` com relógio falso: remove `wa-` e `operator` não vigentes; nunca remove vigente (`linked`, `ending`, `creating` pendente, inclusive criação retida entre listar e ler), nome fora do formato, nem `operator` com a tabela vazia (O2, O4); aviso de resíduo pede a remoção uma vez e recebe `404`; falha de remoção repete na volta seguinte sem bloquear conta; integração ou armazenamento fora; sem sobreposição (FR-019d)
- [ ] T021 [US4] Implementar `features/connections/residue.service.ts` (60 s e na subida), o pedido de remoção no recebimento de aviso, e iniciar e parar em `apps/backend/src/main.ts`. Teste: T020
- [ ] T022 [US4] `infra/scripts/check-retention.mjs`: no banco da integração, reprovar instância com nome fora do formato e informar a contagem sem vínculo (resíduo), sem imprimir nomes; casos antes em `infra/test/check-retention.test.mjs` (O10, FR-016)
- [ ] T023 [US2] Teste em `apps/backend/test/safe-errors.test.ts`: após pareamento, avisos, redefinição, abandono e conferência com sentinelas, 0 ocorrências de QR code, número, nome de perfil, token e conteúdo em saída, armazenamento falso e respostas a outras contas (SC-006, FR-008)

**Verificação**: `pnpm verify && pnpm test:storage`

## Phase 4: US2 e US1 - tela presa à conta e interface por conta (complexidade: média-alta)

**Teste independente**: na web com backend falso, cada conta usa a própria área e uma aba antiga nada lê nem altera da conta nova.

- [ ] T024 [US2] Testes em `apps/backend/test/authorization.test.ts` e `isolation.test.ts`: toda rota protegida, menos `GET /api/session`, sem `x-account-name` ou com outro nome → `409 ACCOUNT_CHANGED` sem efeito, antes das demais recusas (US2.7: estado, avisos, renovar, parear, desconectar, sair, trocar senha, gestão)
- [ ] T025 [US2] Implementar em `apps/backend/src/features/accounts/access.guard.ts`; ajustar os auxiliares de teste (`apps/backend/test/accounts.ts`) e os testes existentes, inclusive os de `apps/backend/test-storage/` que chamam rotas protegidas. Teste: T024
- [ ] T026 [US2] Testes web em `apps/web/test/` (`access.test.tsx`, `status.test.tsx`, novo `connections.test.tsx`) e `fake-backend.ts` no contrato novo: toda chamada de área de conta leva o nome da tela; troca de conta em outra aba descarta QR code, estado, avisos e alertas e passa a mostrar B ou o login, inclusive com resposta atrasada, `ACCOUNT_CHANGED` em cada ação e sem ação em até 10 s; conta comum com a área de WhatsApp e sem gestão; senha provisória sem área (US1.7, US2.5, US2.7)
- [ ] T027 [US2] Implementar em `apps/web/src/shared/api/http.ts` (nome da conta obrigatório nas chamadas protegidas), `features/{accounts,session,notices}`, `app/Workspace.tsx`, `features/accounts/useAccess.ts` (5 s; `ACCOUNT_CHANGED` confere na hora) e `shared/alerts/useAlerts.ts`. Teste: T026
- [ ] T028 [US1] Testes web: aviso de privacidade com todos os itens de FR-009 antes de parear; redefinição só após confirmação, com o mesmo texto para qualquer conta comum, cancelar não envia (US4.2, US4.9); recusa por integração indisponível; parear, desconectar e redefinir com prazo de 125 s; renovação não envia pedido com outro pendente
- [ ] T029 [US1] Implementar em `apps/web/src/features/session/{SessionPanel.tsx,api.ts}`, `features/accounts/{AccountsPanel.tsx,management-api.ts}`, `shared/api/http.ts`; remover a mensagem de WhatsApp indisponível; textos em `shared/i18n/messages/{en,es}.ts` e termos em `docs/glossary.md`; atualizar `test/pseudo-locale.test.tsx`. Teste: T028 (FR-009, FR-010, FR-015)
- [ ] T030 [US1] `apps/web/nginx.conf.template`: `proxy_read_timeout 130s`; caso em `infra/test/protections.test.mjs`, antes, que reprove valor menor que o prazo da interface
- [ ] T031 [US1] Telas novas em `apps/web/browser/{fixtures.ts,layout.spec.ts,interaction.spec.ts}`: área da conta comum, aviso de privacidade, confirmação da redefinição (320 a 1920, teclado, alvos). Verificar: `pnpm test:browser`

**Verificação**: `pnpm verify && pnpm test:storage && pnpm test:browser`

## Phase 5: US3 - ambiente real, documentação e entrega (complexidade: alta; usa Docker)

- [ ] T032 [US3] Novo `infra/verify/scenarios/atualizacao-003.mjs` (origem `c814cba`), registrado em `infra/verify/environment.mjs` (e `infra/test/verify-environment.test.mjs`): administrador, conta comum, instância `operator` sintética e avisos; `env:up` sem editar o `.env`; mesmas contagens e instância para o administrador; conta comum sem avisos; aviso novo de `operator` contado; integração parada mostra indisponível e volta sem novo pareamento; volumes preservados (US3.1, US3.2, US3.6, SC-003)
- [ ] T033 [US1] Novo `infra/verify/scenarios/conexoes.mjs` na Evolution real, sem número: duas contas pareiam (instâncias distintas), avisos sintéticos só na conta certa, desconectar remove a instância, redefinir remove a instância em pareamento, instância `wa-` órfã criada direto na integração some em até 90 s e `operator` vigente permanece; `check:env`, `check:secrets` e `check:retention` pelo `expectCheck`, e logs sem dados. Se a Evolution real divergir do contrato, corrigir backend, falso e contrato e registrar em research.md
- [ ] T034 [US3] Ajustar `infra/verify/scenarios/{common.mjs,novo.mjs,indisponibilidade.mjs,atualizacao.mjs,atualizacao-002.mjs}` ao contrato novo (cabeçalho, vínculo, avisos por conta, conta comum com área própria); nos de atualização, conferir que tudo fica com o administrador criado depois (US3.3)
- [ ] T035 [P] [US1] `README.md` (WhatsApp por conta, atualizar a partir da 003, redefinição depende da integração) e casos em `infra/test/docs.test.mjs`, antes (FR-017)
- [ ] T036 [P] [US2] `docs/architecture.md` (comunicações, quem chama o quê, vínculo e atribuição dos avisos, resíduo e risco residual, retenção por conexão, trava e prazos), `docs/organization.md` (área `connections`, `x-account-name` em rota nova), `docs/glossary.md` (conexão, vínculo, resíduo); remover o que ainda diga que há um número só; revisar `.env.example` sem item novo (FR-017, O10)
- [ ] T037 [P] [US1] `docs/whatsapp-pairing.md`: pareamento por conta, roteiro com duas contas, aviso de privacidade, efeito da redefinição, remoção pelo celular e risco residual do spec; `docs/validacao-final.md`: acrescentar, sem marcar, dois números reais isolados, atualizar a 003 pareada sem novo pareamento, redefinir conta pareada e conferir o celular, revisão en/es, SC-007; reescrever os itens da 003 que supõem conta comum sem WhatsApp, sem marcá-los (FR-017, O10)
- [ ] T038 [US3] `pnpm verify:real` inteiro com código 0 (os cenários executam `check:env`, `check:secrets` e `check:retention`); resultados em `quickstart.md`; `docs/roadmap.md` não muda aqui. Conferir que nenhum projeto `whatsapp-agent-verify-*` sobrou e `git status` sem `.env`

**Verificação**: `pnpm verify && pnpm verify:real`

## Dependencies

Fases em ordem: 1 → 2 → 3 → 4 → 5. `[P]` marca arquivos independentes dentro da fase.

## Cobertura (analyze)

| Requisito | Tarefas |
|---|---|
| FR-001, FR-002 | T002, T003, T011, T015 |
| FR-003, FR-004 | T011 a T015 |
| FR-005, FR-006 | T013, T014, T024 a T027 |
| FR-007, FR-008 | T002, T007, T011, T023 |
| FR-009, FR-015 | T028, T029, T031 |
| FR-010, FR-011 | T016 a T018, T028, T029 |
| FR-012 | T004, T005, T006, T017 |
| FR-013, FR-014 | T002, T003, T013, T032, T034 |
| FR-016 | T008, T022 |
| FR-017 | T029, T035 a T037 |
| FR-018, FR-019 | T011, T012, T015, T017, T019 a T021 |
| US1, US2 | T011, T013, T024, T026, T033 |
| US3 | T002, T032, T034 (US3.4: T032 sem edição; US3.5: T002) |
| US4.1 a US4.17 | .1,.3,.5,.8,.9,.12: T016; .2: T028; .4,.16: T017; .6: T004, T006; .7,.10,.11: T015, T017; .13 a .15, .17: T019 |
| SC-001 a SC-006 | T002, T013 (001); T013, T024 (002); T032 (003); T015, T017, T019, T024, T026 (004); T019 (005); T023, T033 (006) |
| SC-007 | pendência humana: T037 |
| Casos de borda | T011, T013, T015, T016, T019 |
| Observações O1 a O10 | O1 T017/T018; O2 T002/T020; O3 T011/T012; O4 T020/T021; O5 T019; O6 T015/T028/T030; O7 T016; O8 T016; O9 T017; O10 T022/T036/T037 |
