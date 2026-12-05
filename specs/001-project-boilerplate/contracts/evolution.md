# Contrato: backend ↔ Evolution API 2.3.8

## Backend → Evolution (`http://evolution:8080`, cabeçalho `apikey: $EVOLUTION_API_KEY`)

| Uso | Chamada | Timeout |
|---|---|---|
| disponibilidade | `GET /instance/fetchInstances` (corpo descartado) | 3 s |
| estado | `GET /instance/connectionState/operator` → `instance.state`; `404` = desconectado | 5 s |
| criar e obter QR | `POST /instance/create` → `qrcode.base64` | 20 s |
| QR vigente / reconectar | `GET /instance/connect/operator` → `base64` (pode faltar) | 20 s |
| desconectar | `DELETE /instance/logout/operator` (ignorar `400`/`404`), depois `DELETE /instance/delete/operator` (ignorar `400`/`404`) | 20 s |

Corpo da criação:

```json
{
  "instanceName": "operator",
  "integration": "WHATSAPP-BAILEYS",
  "qrcode": true,
  "groupsIgnore": true,
  "alwaysOnline": false,
  "readMessages": false,
  "readStatus": false,
  "syncFullHistory": false,
  "webhook": {
    "url": "http://backend:3000/webhooks/evolution",
    "byEvents": false,
    "base64": false,
    "headers": { "x-webhook-secret": "$WEBHOOK_SECRET" },
    "events": ["MESSAGES_UPSERT", "CONNECTION_UPDATE"]
  }
}
```

Fluxo de pareamento (serializado no backend; uma operação por vez):

1. estado `open` → `409`.
2. `404` → criar.
3. `connecting` ou `close` → `connect`; se o estado passar a `open` (sessão restaurada), sem QR.
4. sem QR, responder `qrCode: null`. O backend **nunca** apaga a instância por conta própria (a falha
   pode ser passageira); para recomeçar, o operador usa "desconectar" e pareia de novo.

Respostas e erros da Evolution nunca são repassados nem registrados em log.

## Evolution → backend (aviso)

`POST http://backend:3000/webhooks/evolution`, cabeçalho `x-webhook-secret`.

Aceito somente se:

- segredo presente e igual (comparação em tempo constante); senão `401`;
- corpo JSON objeto com: `event` string `^[a-z]+([._-][a-z]+)*$` (máx. 64); `instance` ==
  `"operator"`; `data` objeto ou array; `date_time` string; senão `400`;
- tamanho até 5 MB; senão `413`.

Aceito → `200`, incrementa o contador do tipo (`messages.upsert`, `connection.update`, senão
`other`). `data`, `sender`, `apikey`, `server_url`, `destination` são descartados sem leitura,
armazenamento ou log. Rejeitado não conta. Avisos perdidos não são recuperados.

## Testes

Automatizados usam um servidor HTTP falso da Evolution e avisos sintéticos com marcadores
(ex.: `SENTINELA-CONTEUDO`, `00000000000@s.whatsapp.net`), verificando que não aparecem em resposta,
log ou arquivo.
