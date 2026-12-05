# Contrato: navegador → backend

Mesma origem da interface (`http://localhost:${WEB_PORT}`); `web` repassa `/api/` a
`http://backend:3000`. JSON. Respostas com `Cache-Control: no-store`.
Erros: `{ "error": { "code": "STRING_CONSTANTE" } }`, sem detalhes internos.

## Públicas

### GET /api/health → 200

```json
{ "backend": "available", "whatsappIntegration": "available" }
```

`whatsappIntegration`: `available` (consulta autenticada à Evolution respondeu 2xx em até 3 s) |
`unauthenticated` (401/403) | `unavailable` (erro de rede, timeout ou outro status).
Nada além desses dois campos.

### POST /api/operator/session

Corpo `{ "secret": "..." }`. Correto → `204` + cookie `operator_session` (`HttpOnly`,
`SameSite=Strict`, `Path=/api`, `Max-Age=28800`). Incorreto ou ausente → `401`
`INVALID_CREDENTIALS`. Comparação em tempo constante.

## Protegidas (cookie válido; senão `401` `UNAUTHORIZED`, sem revelar estado)

| Método e rota | Resposta |
|---|---|
| `GET /api/operator/session` | `204` |
| `DELETE /api/operator/session` | `204`, invalida o token |
| `GET /api/whatsapp/session` | `200 {"state":"connected\|connecting\|disconnected\|integration_unavailable"}` |
| `POST /api/whatsapp/session/pairing` | `200 {"state":"connecting","qrCode":"data:image/png;base64,..."\|null}`; conectado → `409 SESSION_ALREADY_CONNECTED`; integração fora → `503 INTEGRATION_UNAVAILABLE`. Idempotente: repetir devolve o QR vigente ou gera novo |
| `DELETE /api/whatsapp/session` | `204` (também se já desconectado); integração fora → `503` |
| `GET /api/whatsapp/notices` | `200` no formato de `notices.json` ([data-model](../data-model.md)) |

Toda requisição `POST`/`DELETE` em `/api/` exige `content-type: application/json` quando houver corpo
e o cabeçalho `x-requested-with: whatsapp-agent`; senão `403 FORBIDDEN`.
O backend não habilita CORS.

## Interna (não repassada por `web`, sem porta no host)

`GET /health/live` → `200 {"status":"ok"}` (usada só pelo healthcheck; não consulta a Evolution).

## Interface (página provisória)

- Estados de `/api/health`, atualizados a cada 10 s; falha, timeout de 5 s ou resposta inválida →
  "backend indisponível" e integração "desconhecida".
- Segredo em campo `type=password`; nunca gravado em storage, URL ou console.
- Autenticado: estado da sessão (a cada 3 s), parear, imagem do QR (renovada a cada 5 s enquanto
  `connecting`), desconectar, tabela de avisos (tipo, horário, quantidade; a cada 5 s), sair.
