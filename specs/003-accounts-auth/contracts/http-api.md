# Contrato: API HTTP (alterações)

Sobre os contratos da 001 e 002. `/api/operator/session` e `GET /health/live` deixam de existir (404).
Erros no formato `{"error":{"code":...}}`. Alterações de estado exigem `x-requested-with:
whatsapp-agent` e corpo JSON (`403 FORBIDDEN`).

## Acesso por rota

| Rota | Quem |
|---|---|
| `GET /api/health`, `POST /api/session` | público |
| `GET /health/ready` | público, só rede interna |
| `POST /webhooks/evolution` | segredo do aviso (inalterado) |
| `GET`, `DELETE /api/session`; `PUT /api/session/password` | qualquer conta autenticada, inclusive com senha provisória |
| `GET`, `DELETE /api/whatsapp/session`; `POST /api/whatsapp/session/pairing`; `GET /api/whatsapp/notices` | administrador |
| `GET`, `POST /api/accounts`; `PUT /api/accounts/status`; `PUT /api/accounts/password` | administrador |

Recusas comuns às protegidas: `401 UNAUTHORIZED` (sem acesso válido); `403 PASSWORD_CHANGE_REQUIRED`;
`403 FORBIDDEN` (papel), igual para conta existente ou não; `503 STORAGE_UNAVAILABLE` (há cookie e não
é possível conferir).

## Rotas

| Rota | Corpo | Respostas |
|---|---|---|
| `GET /api/health` | - | o da 002 mais `"administrator":"present"\|"missing"\|"unknown"` (`unknown` sem armazenamento) |
| `POST /api/session` | `{name,password}` | `200 {name,role,passwordChangeRequired}` e cookie; `401 INVALID_CREDENTIALS` (inexistente, errada ou desativada); `429 TRY_LATER`; `400 BAD_REQUEST` (ausente, vazio, longo); `503` |
| `GET /api/session` | - | `200 {name,role,passwordChangeRequired}` |
| `DELETE /api/session` | - | `204`, apaga o acesso atual e o cookie |
| `PUT /api/session/password` | `{currentPassword,newPassword}` | `204`; `400 PASSWORD_LENGTH`, `PASSWORD_EQUALS_NAME`, `PASSWORD_UNCHANGED` (nova igual à atual informada; conferidos antes, sem contar tentativa); `400 CURRENT_PASSWORD_INCORRECT`; `400 BAD_REQUEST` (atual ausente, vazia ou longa: sem conferir nem contar; a interface a trata como atual incorreta); `429 TRY_LATER` (bloqueado: não confere, não encerra); `401 ACCESS_ENDED` (esta falha atingiu o limite: acesso apagado) |
| `GET /api/accounts` | - | `200 {"accounts":[{name,role,status:"active"\|"disabled",createdAt}]}` e nada mais |
| `POST /api/accounts` | `{name,password}` | `201`; `400 NAME_INVALID`, `PASSWORD_LENGTH`, `PASSWORD_EQUALS_NAME`; `409 NAME_IN_USE` |
| `PUT /api/accounts/status` | `{name,status}` | `204` (repetir é aceito); `400`; `404 NOT_FOUND`; `403 ADMINISTRATOR_PROTECTED` |
| `PUT /api/accounts/password` | `{name,password}` | `204`, senha provisória, acessos e bloqueio removidos, estado mantido; `400 PASSWORD_*`; `404`; `403 ADMINISTRATOR_PROTECTED` |

`role`: `administrator` ou `common`. Cookie `account_session` (`HttpOnly; SameSite=Strict; Path=/api;
Max-Age=28800`). Nenhuma resposta contém senha, hash, token ou identificador interno.

## Códigos que a interface traduz

`INVALID_CREDENTIALS`, `TRY_LATER`, `ACCESS_ENDED` (volta ao login com a mensagem de tentar mais
tarde), `STORAGE_UNAVAILABLE`, `CURRENT_PASSWORD_INCORRECT`, `PASSWORD_LENGTH`,
`PASSWORD_EQUALS_NAME`, `PASSWORD_UNCHANGED`, `NAME_INVALID`, `NAME_IN_USE`, além dos da 002. Outro:
falha genérica.
