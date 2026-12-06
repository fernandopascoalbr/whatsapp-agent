# Contrato HTTP: caixa de entrada (alterações sobre a 004)

Todas as rotas abaixo: `@OwnAccount()` (login, senha definitiva, conta ativa), `x-account-name`
obrigatório (`409 ACCOUNT_CHANGED`), conexão sempre derivada do acesso. Identificador que não é UUID,
inexistente ou de outra conta: o mesmo `404 NOT_FOUND`. Armazenamento fora: `503 STORAGE_UNAVAILABLE`.
Nenhum nome, número ou texto em caminho, query ou corpo de erro. Respostas com `Cache-Control: no-store`.

| Método e caminho | Corpo / query | Sucesso |
|---|---|---|
| `GET /api/inbox` | | `200 { policyVersion, accepted, collecting, retentionDays, sealedAt, linkState }` |
| `POST /api/inbox/accept` | `{ version }` igual à vigente | `204`; outra versão: `409 ACCEPT_VERSION_OUTDATED` |
| `PUT /api/inbox/retention` | `{ days, confirm? }` inteiro 1 a 180 | `204`; fora da faixa ou tipo: `400`; redução sem `confirm: true`: `409 CONFIRMATION_REQUIRED`, nada muda |
| `DELETE /api/inbox/history` | `{ confirm: true }` | `204`; sem confirmação: `409 CONFIRMATION_REQUIRED` |
| `GET /api/inbox/conversations` | `limit`, `before` (cursor) | `200 { items: [{ id, kind, name, number, lastAt, last: { kind, text, origin } }], next }` |
| `GET /api/inbox/conversations/{id}/messages` | `limit`, `before` | `200 { items: [MessageItem], next }` (mais novas primeiro); conversa fora: `404` |
| `GET /api/inbox/contacts` | `limit`, `before` | `200 { items: [{ id, conversationId, name, number }], next }` |
| `GET /api/inbox/media` | `kind` (`image` `audio` `video` `document` `sticker` `location` `contact`), `limit`, `before` | `200 { items: [{ messageId, conversationId, kind, bytes, caption, at, imageState }], next }` |
| `GET /api/inbox/images/{messageId}` | | `200` binário (cabeçalhos em research R7); não guardada ou fora: `404` |
| `POST /api/inbox/conversations/{id}/messages` | `{ text, key }` (`key` UUID da tela) | `200 MessageItem` |
| `POST /api/whatsapp/session/pairing` | corpo opcional `{ inboxVersion? }` | como na 004; se for a versão vigente, grava o aceite junto do início do vínculo |

`MessageItem`: `{ id, origin, kind, text, truncated, at, authorName, authorNumber, bytes, image:
{ state: 'stored'|'not_stored', reason?, width?, height? } | null, send: { state, error? } | null }`.
Listas nunca incluem o arquivo da imagem.

Envio, recusas sem acionar a integração, todas com `{ error: { code } }`: `400 BAD_REQUEST` (texto
vazio, mais de 4.096 caracteres, `key` inválida), `403 CONVERSATION_READ_ONLY` (grupo),
`409 SESSION_NOT_CONNECTED` (vínculo inexistente ou não `open`), `409 SEND_KEY_REUSED` (mesma chave,
texto diferente), `429 SEND_RATE_LIMIT` (mais de 20 por minuto na conexão), `404`. Conta com senha
provisória ou desativada: recusada pela guarda (`403`/`401`). Falha da integração depois de aceito:
`200` com `send.state = failed|unconfirmed` e `send.error` (`INTEGRATION_UNAVAILABLE` ou `REJECTED`);
a causa nunca é repassada. Repetir a mesma `key` e texto devolve a linha existente; se `failed`,
reenvia uma vez.

Aviso da Evolution (`POST /webhooks/evolution`): corpo de até 24 MB (demais rotas: 16 KB).
`messages.upsert` com `data` estruturalmente inválida (sem `key.id`, `key.remoteJid`,
`messageTimestamp` numérico ou objeto `message`): `400`. Válido mas sem conversa (status, canais,
protocolo, histórico): conta e responde `200`. Armazenamento fora: `503`, nada guardado nem contado.

Códigos novos traduzidos na interface (FR-020): `ACCEPT_VERSION_OUTDATED`, `CONFIRMATION_REQUIRED`,
`CONVERSATION_READ_ONLY`, `SESSION_NOT_CONNECTED`, `SEND_KEY_REUSED`, `SEND_RATE_LIMIT`, os motivos de
imagem (`too_large`, `quota`, `not_delivered`, `not_image`, `dimensions`) e de envio.
