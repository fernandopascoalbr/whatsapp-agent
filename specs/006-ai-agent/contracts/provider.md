# Contrato: backend → provedor de IA

Só o backend chama. HTTPS, `redirect: 'error'`, prazo de 30 s (`AbortSignal.timeout`), sem repetição, sem
ferramentas. O corpo e os cabeçalhos da resposta de erro nunca são registrados nem repassados.

## Validar o token (sem conteúdo de conversa)

| Provedor | Chamada | Cabeçalhos |
|---|---|---|
| Anthropic | `GET https://api.anthropic.com/v1/models?limit=1` | `x-api-key`, `anthropic-version: 2023-06-01` |
| OpenAI | `GET https://api.openai.com/v1/models` | `Authorization: Bearer` |

`200` = válido; `401`/`403` = `AI_TOKEN_REJECTED`; rede, prazo, `5xx`, `429` = `AI_PROVIDER_UNAVAILABLE`.

## Redigir a resposta

| Provedor | Chamada | Corpo |
|---|---|---|
| Anthropic | `POST /v1/messages` | `{ model, max_tokens: 1024, system, messages: [{ role: 'user'\|'assistant', content }] }`; resposta: primeiro bloco `text` |
| OpenAI | `POST /v1/chat/completions` | `{ model, max_completion_tokens: 1024, messages: [{ role: 'system', content }, ...] }`; resposta: `choices[0].message.content` |

Papéis: "contato" = `user`, "eu" = `assistant`; turnos consecutivos do mesmo papel são unidos com linha em
branco; se o primeiro for `assistant`, é removido; o último é sempre `user` (o gatilho).

## Classificação de erro (valor interno `reason`)

`401`/`403` → `auth` (pausa o agente); `429` e cota (`402`, `insufficient_quota`) → `quota`; prazo → `timeout`;
rede e `5xx` → `unavailable`; corpo ilegível, sem texto, vazio ou acima de 4.096 → `invalid_response`/`empty`/`too_long`.

## Simulação nos testes

`apps/backend/test/fake-ai-provider.ts` (interface `AiProvider` programável: devolve texto, erro por classe,
atraso controlado por promessa, contador de chamadas e captura do que recebeu para conferir minimização) e, para os
adaptadores, um servidor `node:http` local em porta efêmera (`AI_*_BASE_URL`). No `test:environment` um serviço
simulado em `infra/verify/compose.agent.yaml` ocupa o lugar do provedor. Nenhum teste toca a internet.
