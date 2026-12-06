# Contrato: backend ↔ Evolution API 2.3.8 (alterações sobre a 001)

`{n}` é o nome do vínculo: `operator` (preservado, nunca criado) ou `wa-<32 hex>`.

| Uso | Chamada | Prazo | Sucesso |
|---|---|---|---|
| disponibilidade | `GET /instance/fetchInstances` (corpo descartado) | 3 s | `2xx` |
| listar | `GET /instance/fetchInstances` → lista; lê-se somente `name` de cada item | 5 s | `2xx` com lista |
| estado | `GET /instance/connectionState/{n}` → `instance.state`; `404` = inexistente | 5 s | |
| criar | `POST /instance/create`, corpo da 001 com `instanceName: {n}` → `qrcode.base64` | 20 s | `2xx` |
| renovar | `GET /instance/connect/{n}` → `base64` (pode faltar) | 20 s | `2xx` |
| sair | `DELETE /instance/logout/{n}` | 15 s | `2xx`, `400`, `404` |
| remover | `DELETE /instance/delete/{n}` | 15 s | `2xx`, `404`; `400` somente se o estado em seguida for `404` |

Qualquer outro resultado é pedido sem confirmação. Na remoção de resíduo, a falha de sair é ignorada
e a de remover fica para a conferência seguinte. Respostas e erros nunca são repassados nem
registrados.

## Evolution → backend

Como na 001, com `instance` aceito quando é o nome de um vínculo vigente (senão `404`).

## Integração falsa dos testes

`apps/backend/test/fake-evolution.ts` passa a ter instâncias por nome e permite, por rota, **reter**
um pedido: saber que chegou; responder; derrubar a ligação sem executar (pedido abandonado); e
executar depois (efeito atrasado). Nenhum teste de intercalação depende de tempo.
