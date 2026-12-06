# Contrato HTTP: agente de IA

Todas as rotas: `@OwnAccount()` (login, senha definitiva, conta ativa), `x-account-name` obrigatório
(`409 ACCOUNT_CHANGED`), conexão derivada do acesso, nunca do corpo. Identificador inexistente, de outra conta ou
não UUID: o mesmo `404 NOT_FOUND` (inclusive administrador). Armazenamento fora: `503 STORAGE_UNAVAILABLE`.
`Cache-Control: no-store`. Nenhum token, prompt, texto, nome ou número em caminho, query ou corpo de erro.

| Método e caminho | Corpo / query | Sucesso |
|---|---|---|
| `GET /api/agent/credentials` | | `200 { available, items: [{ provider, mask, state: 'ok'\|'unreadable' }] }` (`available=false` sem `AI_TOKEN_KEY`) |
| `PUT /api/agent/credentials/{provider}` | `{ token }` 8 a 512 caracteres | `204`; `provider` inválido `404`; recusado pelo provedor `422 AI_TOKEN_REJECTED`; provedor fora `502 AI_PROVIDER_UNAVAILABLE`; sem chave `503 AI_KEY_MISSING`; nada é gravado nos erros |
| `DELETE /api/agent/credentials/{provider}` | | `204`; remover o do provedor ativo desliga o agente |
| `GET /api/agent` | | `200 { noticeVersion, accepted, enabled, pausedReason, provider, model, mode, prompt, usingDefaultPrompt, timezone, windows, defaults: { model: { anthropic, openai } }, pendingCount }` |
| `PUT /api/agent` | `{ enabled, provider, model, mode, prompt?, timezone, windows }` | `204`; `400 BAD_REQUEST` (prompt acima de 4.000, faixa inválida ou sobreposta, fuso desconhecido, modo ou provedor inválido); `409 AGENT_NOT_READY` (ligar sem token do provedor, sem aceite ou sem coleta vigente da 005) |
| `POST /api/agent/accept` | `{ version }` igual à vigente | `204`; outra versão `409 ACCEPT_VERSION_OUTDATED` |
| `POST /api/agent/resume` | | `204`; só se `pausedReason` e o token do provedor estão válidos; senão `409 AGENT_NOT_READY` |
| `GET /api/agent/drafts` | `limit`, `before` | `200 { items: [{ id, conversationId, text, createdAt, expiresAt }], next }` só `state = draft` |
| `POST /api/agent/drafts/{id}/approve` | `{ text? }` 1 a 4.096 | `200 MessageItem` (005); rascunho rejeitado, expirado, obsoleto, regra não satisfeita ou já despachado: `409 DRAFT_NOT_AVAILABLE` (nada enviado); `409 SESSION_NOT_CONNECTED`, `429 SEND_RATE_LIMIT` como na 005 |
| `POST /api/agent/drafts/{id}/reject` | | `204`; indisponível `409 DRAFT_NOT_AVAILABLE` |
| `GET /api/agent/runs` | `limit`, `before` | `200 { items: [{ id, conversationId, state, reason, mode, at }], next }` (sem texto) |
| `PUT /api/inbox/contacts/{id}/manual` | | `204`; contato de conversa individual da conexão; idempotente |
| `DELETE /api/inbox/contacts/{id}/manual` | | `204`; idempotente |

Alterações sobre a 005: `GET /api/inbox/contacts` aceita `manual=true` e cada item ganha `manual: boolean`;
`GET /api/inbox/conversations` ganha `manual` nas individuais (grupo: ausente). `MessageItem.origin` ganha `agent`.
`PUT/DELETE .../manual` em contato inexistente ou de grupo: `404`.

Códigos novos traduzidos na interface (FR-019): `AI_TOKEN_REJECTED`, `AI_PROVIDER_UNAVAILABLE`, `AI_KEY_MISSING`,
`AGENT_NOT_READY`, `DRAFT_NOT_AVAILABLE`, os estados e motivos de `agent_run` e `pausedReason`.

Adendo (F9, aditivo): `GET /api/inbox/conversations` devolve `contactId` nas conversas individuais, para a
marca de resposta manual na conversa. Nenhum campo existente foi removido ou renomeado.
