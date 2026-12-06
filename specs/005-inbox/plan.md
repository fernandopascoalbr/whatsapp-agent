# Implementation Plan: Caixa de entrada

**Branch**: `feat/005-inbox` | **Date**: 2026-12-06 | **Spec**: [spec.md](./spec.md)

**Input**: `specs/005-inbox/spec.md` (aprovado pelo Auditor no commit `9ab6c82`)

## Summary

A plataforma passa a guardar mensagens, contatos, conversas e imagens **no `appdb`** (nenhuma
dependência, serviço, porta, volume ou item de configuração novo). O aviso da Evolution
(`messages.upsert`) é decidido e gravado em **uma transação** que trava a conta (`FOR SHARE`) e a linha
da conexão (`FOR UPDATE`): é o mecanismo de "sem intervalo observável" (research R4). A selagem é um
contador por conexão (`seal`) incrementado **na mesma transação que grava a senha provisória**; toda
leitura exige `seal` igual ao vigente, então o histórico anterior some de todas as rotas sem
reescrever linhas (R5). Retenção por `at` (horário da mensagem limitado à chegada), apagamento em
lotes por um descarte de 60 s, `check:retention` estendido e testado de forma negativa (R11). Imagens
em tabela à parte, nunca incluída em listas (R7), com leitura de cabeçalho própria (sem biblioteca).
Resposta manual idempotente por chave gravada na própria mensagem (R8). Tela única de caixa de entrada
sem roteador, atualizada por consulta de 10 s.

Detalhes: [research.md](./research.md), [data-model.md](./data-model.md),
[contracts/http-api.md](./contracts/http-api.md), [contracts/evolution.md](./contracts/evolution.md),
[quickstart.md](./quickstart.md).

## Technical Context

**Language/Version**: TypeScript 6.0.3; Node `>=24.4.0 <25`

**Primary Dependencies**: as da 004; **nenhuma nova**

**Storage**: PostgreSQL 17.12 no `appdb`; etapa de estrutura 5 (`create-inbox`)

**Testing**: `pnpm test` (Vitest, `node --test`, sem Docker), `pnpm test:storage` (travas, selagem,
retenção e SC-010 no PostgreSQL real), `pnpm test:browser`, `pnpm test:environment`;
`pnpm verify:real` obrigatório antes do PR

**Target Platform**: a da 004 (Evolution 2.3.8 fixada por digest)

**Project Type**: aplicação web em monorepo

**Performance Goals**: mensagem visível em até 10 s; primeira página em até 2 s com 50.000 mensagens
(SC-010); aviso respondido (ou `503`) em até 4 s no armazenamento; apagamento em até 1 hora

**Constraints**: nenhum conteúdo, nome ou número em log, URL, título ou erro; uma única porta
publicada; um único processo de backend; sem volume novo

**Scale/Scope**: poucas contas, uma máquina; até 200 MB de imagens por conexão

## Constitution Check

| Princípio | Situação | Como é atendido |
|---|---|---|
| I. Segredos Protegidos | PASS | nenhum segredo novo; a chave de envio é UUID da tela, não segredo; `apikey` só no backend |
| II. Privacidade das Mensagens | PASS | conteúdo só no `appdb`; rotas por conta (404 igual); selagem; retenção; logs só com mensagens constantes e varredura SC-007; imagem servida só com acesso e inerte; Evolution continua sem gravar mensagens e seu log passa pelo filtro; nenhum serviço externo novo |
| III. Fronteiras | PASS | comunicações abaixo; nenhuma porta, rede ou volume novo; aviso continua validado e autenticado antes do corpo |
| IV. Testes | PASS | teste antes em toda tarefa; concorrência determinística com pausas no armazenamento real (R9); PostgreSQL, navegador e ambiente reais em comandos próprios |
| V. Ambiente Reproduzível | PASS | nenhuma configuração ou versão nova; atualização só por `pnpm env:up` (etapa 5) |
| VI. Simplicidade | PASS | uma etapa de estrutura, uma área `inbox` no backend e uma na web; sem fila, ORM, biblioteca de imagem, volume, tempo real nem roteador; limites em memória (um processo) |

Reavaliado após o desenho: sem violações. `.claude/`, a constitution e `CLAUDE.md` não são alterados.

## Comunicações (constitution III)

Sem partes, redes ou portas novas. Alterações sobre `docs/architecture.md`:

| Quem inicia → destino | Finalidade | Protocolo | Autenticação |
|---|---|---|---|
| navegador → `web` → `backend` | caixa de entrada: ler, aceitar, configurar, responder, buscar imagem | HTTP em loopback e rede `edge` | cookie `account_session` e `x-account-name` |
| `evolution` → `backend` | avisos de mensagem, **agora com conteúdo** (texto, nome, número e, em instâncias novas, mídia em base64; até 24 MB) | HTTP POST, rede `integration` | `x-webhook-secret`, conferido antes do corpo |
| `backend` → `evolution` | além do anterior: enviar texto a um contato (conteúdo da dona vai ao WhatsApp, finalidade da resposta manual) e obter o nome de um grupo | HTTP, rede `integration` | `apikey` |
| `backend` → `appdb` | mensagens, contatos, conversas, imagens, configuração | PostgreSQL, rede `storage` | `app_backend` |

Nenhuma mensagem sai para serviço externo além da Evolution com o WhatsApp (constitution II).
`web`: sem mudança de proxy (o tempo de envio, 45 s, cabe nos 130 s).

## Desenho

### Backend (`apps/backend/src`)

```text
storage/
  migrations/0005-create-inbox.ts
  inbox.ts                 tipos e InboxStore
  inbox-sql.ts             fragmentos de leitura (seal, retenção); único lugar com FROM message
  inbox-ingest.ts          transação de coleta
  inbox-repository.ts      leituras, aceite, retenção, apagar tudo
  inbox-send-repository.ts envio manual
  inbox-purge.ts           descarte em lotes
features/inbox/            NOVA: policy.ts (CURRENT_ACCEPT_VERSION), message-notice.ts, image-header.ts,
                           inbox-ingest.service.ts, inbox.service.ts, inbox.controller.ts,
                           send.service.ts, send-limiter.ts, purge.service.ts, inbox.module.ts, index.ts
features/notices/          webhook entrega a mensagem a features/inbox; corpo até 24 MB (app.ts)
features/connections/      aceite junto do pareamento; replacePassword passa o instante de selagem
integrations/evolution/    criar com base64/groupsIgnore; sendText; findGroupInfos
```

`features/inbox` usa `connections` e `accounts` pelos índices; nenhuma área importa `inbox`, exceto
`notices` (webhook) e `main.ts`.

### Coleta e aceite (FR-001 a FR-004, FR-011; Auditor 2)

Webhook: segredo, formato (004), `data` de `messages.upsert` interpretada por `message-notice.ts`
(descarta tudo que não é listado em contracts/evolution.md); imagem conferida por `image-header.ts`
(tamanho sobre o base64, assinatura, tipo declarado, dimensões); depois a transação de coleta
(data-model). Resposta `200` só depois de gravada. Nome do grupo: depois da transação, se
`needsGroupName`, `findGroupInfos` (3 s, falha ignorada) e `setGroupName`. Repetição não conta o
aviso. Aceite: `POST /api/inbox/accept` ou `inboxVersion` no pareamento, ambos condicionados ao
acesso (`lockAccess`) e gravando `accepted_*` e `collect_from`. `CURRENT_ACCEPT_VERSION` é uma
constante; subi-la pausa a coleta de todas as conexões até novo aceite.

### Selagem e redefinição (FR-009, FR-010; Auditor 1)

Fluxo da 004 inalterado (trava da conta, encerramento do vínculo antes e fora da transação,
senha só com o acesso do administrador válido). A única mudança: `replacePassword` recebe `sealAt` e
incrementa `seal` na transação que grava a senha. Falhou, nada selou. Resposta idêntica com e sem
conteúdo (nenhuma contagem sai). `admin:recover` e a troca da própria senha não passam `sealAt`.

### Retenção, apagar tudo, descarte (FR-012, FR-013, FR-022, FR-023; Auditor 6)

Leitura filtra por prazo e `seal` (ilegível na hora); o descarte apaga (R12). `PUT retention` e
`DELETE history` exigem confirmação no corpo e valem a partir do `COMMIT` (FR-023: a coleta posterior
já lê o novo prazo sob a mesma trava). Armazenamento fora: leitura `503`; descarte tenta de novo.

### Resposta manual (FR-008; Auditor 5)

R8. Prazos somados da operação de envio, em segundos: acesso 3,5, estado 5, `beginSend` 3,5,
`sendText` 20, `finishSend` 3,5, acesso 3,5 = 39; a tela usa 45 e o nginx 130. O teste reprova soma
acima de 40. Não usa a trava de conexão da 004 (não altera o vínculo).

### Interface web (`apps/web/src/features/inbox`)

Cartão "Caixa de entrada" no `Workspace`, com quatro abas por estado local (sem roteador, decisão da
002 preservada): Conversas (lista e conversa com campo de resposta só em individual), Contatos,
Mídias (filtro por tipo), Ajustes (retenção com confirmação, apagar tudo, data da redefinição,
promessa de retenção com o limite dos identificadores). Sem aceite ou com versão antiga, só a
informação e o botão de aceite. Consulta a cada 10 s enquanto a aba está aberta. Imagens por `fetch`
com `x-account-name` e URL de objeto. O aviso de privacidade do pareamento ganha os itens de FR-004 e
envia `inboxVersion`. Textos en e es, tokens de cor, 320 a 1920 px.

### Atualização a partir da 004 (US6; Auditor 7 e 10)

Só a etapa 5, na transação do executor (falha desfaz tudo). Conexões existentes: 30 dias, sem aceite,
sem coleta. Provada em `test:storage` e no cenário novo `atualizacao-004` (código real do merge da
004). Instâncias da 004 não recebem imagens nem grupos até novo pareamento (R1).

## Complexity Tracking

Sem violações. Escolhas registradas: contador de selo em vez de reescrita; imagem em `bytea`;
cabeçalho de imagem próprio; limites em memória.
