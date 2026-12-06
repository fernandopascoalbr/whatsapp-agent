# Contrato: API HTTP (alterações sobre a 003)

## Cabeçalho da tela

Toda rota protegida, **exceto `GET /api/session`**, exige `x-account-name` com o nome de acesso, como
devolvido pelo backend, da conta que a tela mostra. Ausente ou diferente da conta do acesso:
`409 ACCOUNT_CHANGED`, sem ler nem alterar nada. Ordem das recusas: `401 UNAUTHORIZED`,
`409 ACCOUNT_CHANGED`, `403 PASSWORD_CHANGE_REQUIRED`, `403 FORBIDDEN`. `503 STORAGE_UNAVAILABLE`
como na 003.

## Acesso por rota

| Rota | Quem |
|---|---|
| `GET`, `DELETE /api/whatsapp/session`; `POST /api/whatsapp/session/pairing`; `GET /api/whatsapp/notices` | toda conta ativa com senha definitiva, somente sobre a própria conexão |
| `/api/accounts` e abaixo | administrador (inalterado) |
| demais | inalterado |

Nenhuma rota recebe conta ou conexão; parâmetros, campos e cabeçalhos a mais são ignorados.

## Rotas

| Rota | Respostas |
|---|---|
| `GET /api/whatsapp/session` | `200 {state}`: `connected`, `connecting`, `disconnected`, `integration_unavailable` |
| `POST /api/whatsapp/session/pairing` | `200 {state:"connecting",qrCode}`; `409 SESSION_ALREADY_CONNECTED`; `503 INTEGRATION_UNAVAILABLE` (falha, prazo ou espera esgotada); `401` (acesso encerrado em qualquer ponto; nunca com QR code) |
| `DELETE /api/whatsapp/session` | `204`; `503 INTEGRATION_UNAVAILABLE`; `401` (encerrado antes: nada acionado; depois: desconexão mantida) |
| `GET /api/whatsapp/notices` | `200` no formato atual, somente da conexão da conta; vazio sem conexão |
| `PUT /api/accounts/password` | `204` (vínculo encerrado, senha gravada); recusas da 003; `503 INTEGRATION_UNAVAILABLE`; `401` (acesso do administrador encerrado: senha não gravada). Iguais com e sem vínculo |
| `PUT /api/session/password` | como na 003; acesso encerrado ou expirado antes da gravação: `401 UNAUTHORIZED` |
| `POST /webhooks/evolution` | `200` contado; `401`, `400`, `413` como hoje (`instance`: texto de até 64); `404 NOT_FOUND` sem vínculo vigente com esse nome, nada guardado; `503` sem armazenamento |

## Códigos novos que a interface trata

`ACCOUNT_CHANGED`: descartar a tela e conferir o acesso na hora; nenhum alerta sobre a conta anterior.
