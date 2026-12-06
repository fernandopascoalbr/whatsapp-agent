# Contrato: backend e Evolution API 2.3.8 (alterações sobre a 004)

| Uso | Chamada | Prazo | Sucesso |
|---|---|---|---|
| criar (alterado) | `POST /instance/create` com `groupsIgnore: false` e `webhook.base64: true` (eventos e demais campos como na 004) | 20 s | `2xx` |
| enviar texto (novo) | `POST /message/sendText/{n}` `{ number, text }` → `key.id` | 20 s | `2xx` com `key.id` texto de até 128 caracteres; sem ele, sem confirmação |
| nome do grupo (novo) | `GET /group/findGroupInfos/{n}?groupJid=<jid>` → `subject` | 3 s | `2xx` com `subject` texto |

Qualquer outro resultado de envio é falha: `4xx` = `REJECTED`; rede, `5xx`, prazo sem resposta =
sem confirmação (`unconfirmed`) se o pedido chegou a ser enviado, `INTEGRATION_UNAVAILABLE` se a
conexão falhou antes da resposta de qualquer tipo. Respostas e erros nunca são repassados nem
registrados; do envio lê-se somente `key.id`, do grupo somente `subject`.

## Evolution → backend

`messages.upsert`: `data` é uma mensagem. Lê-se somente: `key.id`, `key.remoteJid`, `key.fromMe`,
`key.participant`, `pushName`, `messageType`, `messageTimestamp`, `message.conversation`,
`message.extendedTextMessage.text`, e por tipo `caption`, `mimetype`, `fileLength`, `seconds`
(sem uso), `message.base64`. Todo o resto (miniaturas, `mediaKey`, `url`, `contextInfo`, `source`) é
descartado sem ser guardado. Instâncias da 004 têm `groupsIgnore: true` e `base64: false` (limite em
research R1).

## Integração falsa dos testes

`fake-evolution.ts` ganha: `sendText` (retém, responde, falha, não responde; devolve `key.id`),
`findGroupInfos`, registro das chamadas (para provar "acionou uma só vez" e "não acionou") e o corpo
de criação (para conferir `base64` e `groupsIgnore`).
