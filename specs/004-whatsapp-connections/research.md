# Research: Conexão de WhatsApp por conta

Fonte: código-fonte (mapas) da imagem fixada `evoapicloud/evolution-api:v2.3.8@sha256:b2712c06...`,
lido em 2026-12-05 sem subir ambiente. `EVO/` é a raiz `src/` desse código.

## R1. Várias instâncias

- `WAMonitoringService.waInstances` é um mapa por nome; cada instância tem cliente, sessão, webhook
  e opções próprios (`EVO/api/services/monitor.service.ts`). `Instance.name` é único no banco.
- `POST /instance/create` com nome existente responde `403`; cada criação gera `instanceId` novo
  (UUID). Falhando, remove somente o nome pedido. Com `qrcode:true` espera cerca de 5 s.
- `connect`, `connectionState`, `logout` e `delete` agem só no nome da URL; nome inexistente: `404`.

**Decisão**: uma instância por vínculo, com nome aleatório nunca reutilizado. **Motivo**: a
integração não cancela pedidos recebidos; com nomes distintos, a execução atrasada não alcança
vínculo posterior, sem depender de identificadores da Evolution.
**Descartado**: nome fixo por conta (um `delete` ou `create` atrasado destrói o vínculo novo);
distinguir por `instanceId` (só conhecido depois da resposta, justamente o que falta no abandono).

## R2. Listagem e exclusão

- `GET /instance/fetchInstances` com a chave global devolve as linhas do banco (`name`,
  `connectionStatus` e também dados pessoais do número e o token). Só `name` é lido.
- `DELETE /instance/logout/{n}`: `400` se o estado é `close`; falha ao sair: `500`.
- `DELETE /instance/delete/{n}`: se `open` ou `connecting`, faz `logout` antes; **qualquer** falha
  vira `400`. A remoção de linhas e arquivos é assíncrona.

**Decisão**: resíduo = instância listada com nome no formato da plataforma e fora de vigência; fim
confirmado por `delete` `2xx` ou `404` (ou `400` com estado `404`).

## R3. Vínculo removido pelo celular

`loggedOut` leva a `cleaningUp`: estado `close`, credenciais apagadas, instância mantida; o mesmo
após o limite de QR codes (`no.connection`) e para instância `close` carregada no reinício.
**Consequência**: a plataforma mostra "não conectado"; parear renova a mesma instância; na
redefinição, `logout` responde `400` e `delete` responde `2xx`, o que confirma o fim.

## R4. Avisos

O corpo leva `instance` com o nome. Falha de entrega é repetida (`WEBHOOK_RETRY_MAX_ATTEMPTS=3`),
exceto `400`, `401`, `403`, `404` e `422`. **Decisão**: aviso sem vínculo vigente recebe `404`.

## R5. Isolamento entre abas

O navegador guarda um cookie só. **Decisão**: cabeçalho `x-account-name` conferido na guarda. Nomes
de acesso são únicos, não mudam e a conta não é excluída; o nome já é conhecido pela tela e não vai
em URL. **Descartado**: token de aba (estado novo); comparar só na interface (o spec proíbe).

## R6. Trava

Em memória, porque há um processo de backend e o reinício torna todo pedido pendente abandonado por
definição (FR-019). **Descartado**: trava no PostgreSQL (manteria conexão presa por mais de 50 s).
