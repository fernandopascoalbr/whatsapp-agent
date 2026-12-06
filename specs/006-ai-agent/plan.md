# Implementation Plan: Agente de IA

**Branch**: `feat/006-ai-agent` | **Date**: 2026-12-06 | **Spec**: [spec.md](./spec.md)

**Input**: `specs/006-ai-agent/spec.md` (aprovado no commit `8e061db`)

## Summary

Um agente por conexão lê a conversa individual guardada pela 005 e redige a resposta com o token de IA da
própria dona (Anthropic ou OpenAI), chamado **só pelo backend** em HTTPS. Três decisões sustentam a segurança
(constitution I e II):

1. **Chave de cifra** `AI_TOKEN_KEY` (32 bytes em hexadecimal, `openssl rand -hex 32`) no `.env`, entregue
   **somente ao serviço `backend`** pelo compose; o token fica em `ai_credential` cifrado com AES-256-GCM
   (`node:crypto`, sem biblioteca), com `account_id|provedor` como dado autenticado. A chave nunca está no
   banco nem em volume; trocá-la deixa os tokens ilegíveis (agente pausado, a dona informa de novo). Sem a
   chave o backend sobe normalmente e a função de token responde `503 AI_KEY_MISSING` (research R1).
2. **Serializador da avaliação**: toda decisão passa por transações do `appdb` que travam a conta (`FOR SHARE`)
   e a linha da conexão (`FOR UPDATE`), nesta ordem (a mesma da coleta da 005). Toda mudança de regra (configuração,
   marca manual, aceite, token, desativação, selagem, redefinição) trava a conexão do mesmo jeito e incrementa
   `agent.rule_version`. Há **três pontos de verificação**, cada um uma transação própria: `beginCall`
   (início da chamada ao provedor), `finishCall` (resposta recebida) e `beginDispatch` (decisão de despachar).
   O terceiro grava `dispatching` e vale como ponto sem volta (research R2).
3. **Tetos e idempotência no banco**: os tetos de 6 e 30 por hora contam linhas de `agent_run` com chamada
   iniciada, dentro da transação de `beginCall`; a chave de envio é o `id` da execução (research R3, R4).

Fora desses pontos: gatilho agendado por tabela (`agent_run` em `waiting`, 10 s após a última mensagem),
executor com consulta a cada 2 s, adaptadores `fetch` sem dependência nova, tela "Agente" com consulta de 10 s.

Detalhes: [research.md](./research.md), [data-model.md](./data-model.md),
[contracts/http-api.md](./contracts/http-api.md), [contracts/provider.md](./contracts/provider.md),
[quickstart.md](./quickstart.md).

## Technical Context

**Language/Version**: TypeScript 6.0.3; Node `>=24.4.0 <25`

**Primary Dependencies**: as da 005; **nenhuma nova** (`fetch` e `node:crypto`)

**Storage**: PostgreSQL 17.12 no `appdb`; etapa de estrutura 6 (`create-agent`)

**Testing**: `pnpm test` (Vitest, `node --test`, sem Docker; provedor e integração simulados), `pnpm test:storage`
(serializador, tetos, corrida, retenção, cifra no banco real), `pnpm test:browser`, `pnpm test:environment`;
`pnpm verify:real` antes do PR. Nenhum teste usa token, conta ou provedor reais (FR-018).

**Target Platform**: a da 005

**Project Type**: aplicação web em monorepo

**Performance Goals**: gatilho avaliado em até 2 s após vencer os 10 s; rascunho e registro visíveis em até 10 s
(consulta de 10 s, como na 005)

**Constraints**: nenhum token, prompt, conteúdo, nome ou número em log, URL, título ou erro; nenhuma porta nova;
um único processo de backend; chamada ao provedor com prazo de 30 s, sem repetição, sem seguir redirecionamento

**Scale/Scope**: poucas contas, uma máquina; até 30 chamadas por conexão por hora

## Constitution Check

| Princípio | Situação | Como é atendido |
|---|---|---|
| I. Segredos Protegidos | PASS | token cifrado com chave fora do banco e fora de volume (`AI_TOKEN_KEY` só no `backend`, ausente do `appdb`); máscara só com os 4 últimos caracteres; nunca em resposta, log, erro ou URL; token só no cabeçalho de autenticação da chamada HTTPS do backend; `redirect: 'error'`; `check:secrets` passa a procurar a chave; `.env.example` com valor fictício |
| II. Privacidade | PASS | provedor externo declarado abaixo com finalidade; aceite versionado; só prompt e até 20 mensagens de texto sem nomes, números ou mídia; rotas por conta (404 igual, administrador sem acesso); rascunhos e registros seguem retenção, selagem e apagar tudo; varredura de logs com sentinelas; base legal LGPD é pendência da 008 |
| III. Fronteiras | PASS | navegador só fala com o backend; o backend chama o provedor; comunicações abaixo; nenhuma porta publicada nova; o backend já está na rede `edge` (saída à internet) |
| IV. Testes | PASS | teste antes em toda tarefa; provedores simulados por servidor HTTP local e por interface injetada; concorrência por pausas injetadas no PostgreSQL real |
| V. Ambiente Reproduzível | PASS | um item novo de configuração (`AI_TOKEN_KEY`, opcional no boot, documentado); etapa 6 só por `pnpm env:up`; sem versão nova |
| VI. Simplicidade | PASS | sem fila externa, ORM, biblioteca de IA/criptografia ou tempo real; agendamento por tabela; janela em `jsonb`; um executor em processo |

Reavaliado após o desenho: sem violações. `.claude/`, a constitution e `CLAUDE.md` não são alterados.

## Comunicações (constitution III)

| Quem inicia → destino | Finalidade | Protocolo | Autenticação |
|---|---|---|---|
| navegador → `web` → `backend` | token, configuração, aceite, marcação manual, rascunhos, registro | HTTP, loopback e rede `edge` | cookie `account_session` e `x-account-name` |
| `backend` → provedor de IA (`api.anthropic.com` ou `api.openai.com`, escolhido pela dona) | validar o token (lista de modelos, sem conteúdo) e redigir a resposta (prompt e até 20 mensagens de texto da conversa, sem nomes, números ou mídia) | HTTPS, rede `edge`, prazo de 30 s, sem repetição, sem redirecionamento | token da dona no cabeçalho da chamada (`x-api-key` ou `Authorization`) |
| `backend` → `evolution` | enviar a resposta aprovada ou automática (caminho da 005) | HTTP, rede `integration` | `apikey` |
| `backend` → `appdb` | credenciais cifradas, agente, marcas, execuções | PostgreSQL, rede `storage` | `app_backend` |

Serviço externo novo declarado: **Anthropic** e **OpenAI**, um por conta conforme a escolha da dona, finalidade
"redigir a resposta em nome da dona". Nenhum outro destino. Os endereços são fixos no código; só testes e o
`test:environment` os trocam, por `AI_ANTHROPIC_BASE_URL` e `AI_OPENAI_BASE_URL` (não segredos, ausentes do
`.env.example`, lidos só quando definidos no ambiente do compose de verificação).

## Desenho

### Backend (`apps/backend/src`)

```text
shared/token-cipher.ts        AES-256-GCM: seal/open com chave e dado autenticado; erro constante
storage/
  migrations/0006-create-agent.ts
  agent.ts                    tipos e AgentStore
  agent-sql.ts                único lugar com FROM ai_credential / agent / agent_run / contact_mark
  agent-gate-repository.ts    serializador: beginCall, finishCall, beginDispatch, bump de rule_version
  agent-repository.ts         credenciais, configuração, marcas, rascunhos, registro, retenção
integrations/ai-provider/     provider.ts (interface), anthropic.ts, openai.ts, http.ts (prazo, sem redirecionamento,
                              classificação de erro), context.ts (monta o que vai ao provedor), default-prompt.ts
features/agent/               NOVA: rules.ts (avaliação pura), agent.service.ts, credentials.service.ts,
                              runner.service.ts, drafts.service.ts, agent.controller.ts, agent.module.ts, index.ts
features/inbox/               coleta enfileira o gatilho (mesma transação); envio aceita origem 'agent'
features/connections/         replacePassword remove tokens e desliga o agente na mesma transação da selagem
```

`features/agent` usa `inbox`, `connections` e `accounts` pelos índices; nenhuma área importa `agent`, exceto
`main.ts`. Nenhum `FROM ai_credential|agent|agent_run|contact_mark` fora de `storage/agent-*.ts`.

### Cifra do token (FR-001, FR-002; Auditor 1)

`AI_TOKEN_KEY`: 64 caracteres hexadecimais (32 bytes). Formato `v1 | nonce(12) | tag(16) | texto cifrado`,
`bytea`. Dado autenticado: `account_id|provedor` (um registro copiado para outra conta ou provedor não abre).
Falha ao abrir (chave trocada, registro adulterado): estado `unreadable`, agente pausado com motivo
`token_unreadable`, sem texto de erro da biblioteca. Máscara: `••••` + 4 últimos caracteres, gravada ao salvar.
Salvar: validar no provedor (R5) **antes** de gravar; recusa não grava; substituir e remover apagam a linha
anterior na mesma transação. Testes: ida e volta, chave errada, dado autenticado errado, adulteração, nonce único,
varredura do banco real (texto do token ausente em qualquer coluna e em `pg_dump` lógico simulado por consulta
às tabelas), varredura de respostas e logs.

### Serializador e três checagens (FR-005, FR-006, FR-021; Auditor 2 e 4)

`rules.ts` é uma função pura: recebe um **instantâneo** (agente, conta, vínculo, selo, conversa, contato, marca,
gatilho, mensagens posteriores, contagens da última hora, relógio) e devolve `ok` ou o primeiro motivo da lista
de FR-005. O repositório monta o instantâneo **dentro** da transação travada, então regra e dado são lidos sob a
mesma trava. As três checagens são funções separadas, cada uma em transação própria:

| Checagem | Função | O que faz |
|---|---|---|
| 1. Início da chamada | `beginCall(runId)` | avalia tudo (inclusive tetos); se `ok` grava `calling`, `call_started_at` e `rule_version_at_call`; senão grava `ignored` com motivo e **não há chamada ao provedor** |
| 2. Resposta recebida | `finishCall(runId, resultado)` | reavalia; se `rule_version` mudou desde o início ou a avaliação falha: `cancelled`, resposta descartada; senão valida o texto (vazio, mais de 4.096: `failed`); automático: segue a `beginDispatch`; aprovação: grava `draft` |
| 3. Despacho | `beginDispatch(runId, texto?)` | reavalia (inclui expiração do rascunho); `ok`: grava `dispatching` (**sem volta**) e devolve o texto; senão `cancelled`/`obsolete`/`expired`; duplicada: a segunda vê `dispatching` e é recusada |

Depois de `beginDispatch` o envio usa o caminho da 005 (`beginSend` com chave = `runId`, `sendText`, `finishSend`);
o resultado final é `sent` ou `failed` pelas regras da 005. Mudança confirmada depois do `COMMIT` de
`beginDispatch` vale da próxima avaliação (US2.3b). `rule_version` conta mudança confirmada **durante** a chamada
mesmo que desfeita depois, como pede FR-006; mudanças em outro contato também cancelam (conservador e seguro).
Quem muda regra (`setConfig`, `setManual`, `accept`, `setCredential`, `deleteCredential`, desativação, selagem,
redefinição) usa `lockConnection` e `bumpRuleVersion` na mesma transação.

**Mapeamento SC-001 e SC-008 (testes distintos por checagem)**, todos em `apps/backend/test-storage/`, com pausas
injetadas (hooks), sem espera de tempo:

| Teste | Prova |
|---|---|
| `agent-gate-start.test.ts` | cada condição de FR-005 isolada → `ignored` com motivo, **0 chamadas ao provedor simulado**; mudança confirmada antes de `beginCall` → 0 chamadas; mudança depois → 1 chamada (e cancelamento na checagem 2) |
| `agent-gate-response.test.ts` | pausa entre início e resposta: marcação manual, desligar, remover token, perder aceite, desativar conta, selar, resposta da dona → `cancelled`, 0 envios, 0 rascunhos, registro com motivo (US2.3a, FR-006) |
| `agent-gate-dispatch.test.ts` | pausa entre `finishCall` e `beginDispatch` (e na aprovação): mudança antes → 0 envios; mudança depois → exatamente 1 envio contado (US2.3b); aprovação duplicada em paralelo → 1 envio |
| `agent-race-matrix.test.ts` | matriz condição de FR-005 x ponto de mudança (antes de 1, entre 1 e 2, entre 2 e 3, depois de 3) com o resultado esperado de cada célula |
| `agent-limits-concurrency.test.ts` | SC-008: 200 gatilhos concorrentes de 20 conversas e 2 conexões (`Promise.all`, conexões reais) → nunca mais de 6 por conversa, 30 por conexão por hora; excedentes `ignored` por limite; mudança de hora com relógio injetado |
| `agent-gate-rules.test.ts` (`pnpm test`) | a função pura, uma condição por teste, janelas com fuso e horário de verão |

### Gatilho, agendamento e execução (FR-007, FR-010, FR-011, FR-012, FR-021, FR-022)

Na transação de coleta da 005, mensagem recebida de contato, individual, `text` (ou imagem com legenda),
conexão com agente `enabled`: upsert da execução `waiting` da conversa (índice parcial único), com
`trigger_message_id` = a última e `due_at = chegada + 10 s`; o mesmo contato dentro da janela empurra o prazo
(uma só resposta). Mensagem `fromMe` de origem celular, ou da plataforma que **não** seja o envio de uma
execução (chave de envio ≠ `agent_run.id`), torna obsoleto o rascunho pendente e cancela a execução `waiting`
da conversa (FR-022). O executor (`runner.service.ts`, intervalo de 2 s, injetável nos testes) reivindica execuções
vencidas com `FOR UPDATE SKIP LOCKED`; gatilho com mais de 10 min vira `ignored` (`stale`); execução `calling`
com mais de 60 s após reinício vira `failed` (`interrupted`) e conta nos tetos. Expiração de rascunho (24 h):
varredura do mesmo executor, e a aprovação também confere. O marco de ativação (`active_from`) é gravado
a cada ligar, religar, retomar e trocar de provedor, na mesma transação que muda o estado (quatro testes, US2.5).

### Provedores (FR-008, FR-009; Auditor 3)

`contracts/provider.md`. Interface `AiProvider { validate(token), complete({ token, model, system, turns }) }`;
dois adaptadores com `fetch`, `AbortSignal.timeout(30000)`, `redirect: 'error'`, sem repetição. Contexto
(`context.ts`): prompt da dona (ou o padrão) como instrução de sistema, seguido de uma regra fixa de que o conteúdo
das mensagens é dado; até 20 mensagens de texto do contato e "eu" das últimas 24 h anteriores ao gatilho, em
ordem, sem nomes, números, mídia ou legenda de mídia que não seja o gatilho. Erros classificados em
`auth`, `quota`, `timeout`, `unavailable`, `invalid_response` (sem corpo nem cabeçalho do provedor); `auth`
pausa o agente. Resposta vazia ou acima de 4.096: `invalid_response`.

### Redefinição de senha (FR-003)

`replacePassword` (004/005) recebe também a remoção das credenciais e `enabled = false` nas conexões da conta,
na **mesma transação** da senha e da selagem, com a mesma injeção de falha da 005 (falhou, nada muda).

### Interface web (`apps/web/src/features/agent`)

Cartão "Agente" no `Workspace`, abas por estado local (sem roteador): Provedores (token, mascarado, substituir,
remover), Configuração (ligar, modo, prompt, horários com fuso, aviso e aceite), Pendentes (aprovar com edição,
rejeitar), Registro. Marca "resposta manual" na lista de contatos (com filtro) e no cabeçalho da conversa
individual; grupos sem controle. Consulta de 10 s com a aba aberta. Textos en e es, tokens de cor, 320 a 1920 px.

### Atualização a partir da 005 (US7.4)

Só a etapa 6, na transação do executor. Conexões existentes sem agente (ausência de linha = desligado). Provada em
`test:storage` e no cenário `atualizacao-005`. O `.env` existente não tem `AI_TOKEN_KEY`: o ambiente sobe e a
função de token informa "chave ausente" até a pessoa adicioná-la (ação humana em `docs/validacao-final.md`).

## Complexity Tracking

Sem violações. Escolhas registradas em `docs/decisoes.md`: chave opcional no boot; marca manual por número;
contexto só de texto; contador `rule_version`; agendamento por tabela.
