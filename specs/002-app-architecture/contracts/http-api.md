# Contrato: API HTTP (alterações)

Acrescenta ao [contrato da 001](../../001-project-boilerplate/contracts/http-api.md). Rotas não citadas
não mudam.

| Rota | Situação | Resposta |
|---|---|---|
| `GET /api/health` (público) | sempre que o backend responde | `200 {"backend":"available","whatsappIntegration":"available\|unauthenticated\|unavailable","storage":"available\|unavailable"}`; as duas consultas em paralelo; total abaixo de 4 s |
| `GET /api/whatsapp/notices` | armazenamento disponível | `200` com o mesmo corpo da 001 (`total`, `lastReceivedAt`, `types`) |
| `GET /api/whatsapp/notices` | não preparado, inacessível ou prazo estourado | `503 {"error":{"code":"STORAGE_UNAVAILABLE"}}` em até 4 s |
| `POST /webhooks/evolution` | aviso autenticado, válido e registrado | `200` |
| `POST /webhooks/evolution` | sem registro confirmado | `503 {"error":{"code":"STORAGE_UNAVAILABLE"}}` em até 4 s |
| `GET /health/live` (interno) | processo no ar | `200 {"status":"ok"}` |
| `GET /health/ready` (interno, novo) | preparado desde o início do processo | `200 {"status":"ok"}`; antes disso `503 {"error":{"code":"STORAGE_NOT_PREPARED"}}` |

Autenticação, validação e ordem das recusas (`401`, `400`, `403`) permanecem anteriores a qualquer
acesso ao armazenamento. Rotas de operador e de sessão não consultam o armazenamento.

## Códigos que a interface traduz

| `error.code` | Mensagem do catálogo |
|---|---|
| `SESSION_ALREADY_CONNECTED` | número já conectado |
| `INTEGRATION_UNAVAILABLE` | integração indisponível |
| `STORAGE_UNAVAILABLE` | armazenamento indisponível |
| `INVALID_CREDENTIALS` (login) | acesso negado |
| qualquer outro, ausente ou corpo ilegível | falha genérica |

Valor desconhecido de estado ou de tipo de aviso vira "desconhecido". Em `/api/health`, `storage`
ausente ou não reconhecido aparece como desconhecido, sem afetar a leitura de backend e integração,
que continua como na 001. Sem resposta válida do backend, integração e armazenamento aparecem como
desconhecidos.
