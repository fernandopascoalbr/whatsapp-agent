# Research: Base do Projeto (Boilerplate)

**Data**: 2026-12-05 | **Spec**: [spec.md](./spec.md) | **Plan**: [plan.md](./plan.md)

## Fontes e método

- **Código-fonte da Evolution API, tag `2.3.8`**, commit `182c255ae351ff31043d7d6b872799b809338c42`
  (2026-11-23). Base dos links abaixo (`EVO` =
  `https://github.com/evolution-foundation/evolution-api/blob/2.3.8`).
- **Imagem** `evoapicloud/evolution-api:v2.3.8`, índice multiarquitetura (amd64, arm64)
  `sha256:b2712c06caf333c7a7ade3bbbdd25f70c32abb74537ec75f786c24c99675deb3`
  ([Docker Hub](https://hub.docker.com/r/evoapicloud/evolution-api/tags)). É a versão estável mais
  recente na data; `2.4.0-rc1/rc2` são pré-lançamentos e foram descartados.
- **Documentação oficial** (incompleta sobre log e autenticação de webhook, por isso o código-fonte
  prevalece):
  [variáveis](https://docs.evolutionfoundation.com.br/evolution-api/configuration/env.md),
  [webhooks](https://docs.evolutionfoundation.com.br/evolution-api/configuration/webhooks.md),
  [Redis](https://docs.evolutionfoundation.com.br/evolution-api/requirements/redis.md),
  [banco](https://docs.evolutionfoundation.com.br/evolution-api/requirements/database.md).
- **Ensaio local descartável** (2026-12-05, rede isolada, sem porta publicada, credenciais
  fictícias, nenhum QR lido): imagem acima + `postgres:17.12-alpine3.24`, sem Redis. Contêineres e
  volumes removidos ao final.

## R1. Versão da Evolution API

- **Decisão**: `evoapicloud/evolution-api:v2.3.8` fixada por tag e digest.
- **Motivo**: estável mais recente; a imagem usa Node 24 (`EVO/Dockerfile#L1,L34`; no ensaio,
  `v24.22.3`); sobe sem ativação de licença.
- **Alternativas**: `latest` (proibida pela constitution V); `2.4.0-rc*` (pré-lançamento).

## R2. Dependências de apoio

- **Decisão**: somente PostgreSQL 17 (`postgres:17.12-alpine3.24`). Sem Redis
  (`CACHE_REDIS_ENABLED=false`, `CACHE_LOCAL_ENABLED=true`).
- **Evidência**: o banco é obrigatório (Prisma, provedores `postgresql`/`mysql`,
  `EVO/Docker/scripts/deploy_database.sh`). O Redis é opcional na documentação oficial;
  o motor de cache aceita cache local (`EVO/src/cache/cacheengine.ts`); sem Redis, as chaves da
  sessão vão para arquivos em `/evolution/instances/<id>` e as credenciais para a tabela `Session`
  (`EVO/src/utils/use-multi-file-auth-state-prisma.ts#L90-L105`). Ensaio: migrações e API subiram sem
  Redis.
- **Consequência**: precisam de volume o PostgreSQL e `/evolution/instances`.
- Um dos dois caches MUST estar habilitado, senão o motor fica indefinido.

## R3. Retenção mínima (FR-027)

- **Veredito**: **atendível por configuração**, com a ressalva de identificadores inerentes à sessão.
- **Configuração**: `DATABASE_SAVE_DATA_INSTANCE=true`; `DATABASE_SAVE_DATA_NEW_MESSAGE`,
  `DATABASE_SAVE_MESSAGE_UPDATE`, `DATABASE_SAVE_DATA_CONTACTS`, `DATABASE_SAVE_DATA_CHATS`,
  `DATABASE_SAVE_DATA_LABELS`, `DATABASE_SAVE_DATA_HISTORIC`, `DATABASE_SAVE_IS_ON_WHATSAPP` = `false`
  (`EVO/src/config/env.config.ts#L489-L498`; a última não consta na documentação oficial).
- **Evidência**: na leitura de `whatsapp.baileys.service.ts` e `onWhatsappCache.ts`, as criações de
  mensagem, mídia, contato, conversa, etiqueta e cache de números estão condicionadas a essas chaves;
  as atualizações sem condição só alcançam linhas que, com elas desligadas, não são criadas. Isso é
  conferido em execução real por `check:retention` (tabelas `Message`, `MessageUpdate`, `Media`,
  `Contact`, `Chat`, `Label`, `IsOnWhatsapp` com zero linhas).
- **Retido (necessário à sessão e aos avisos)**:
  - tabela `Instance`: nome da instância, token, número, identificador, nome de perfil e URL da foto
    **do próprio número pareado**, estado e motivo de desconexão (`...baileys.service.ts#L487-L498`);
  - tabela `Session`: credenciais criptográficas da sessão;
  - tabelas `Setting` e `Webhook`: opções, URL do backend e o segredo do webhook (cabeçalho);
  - volume `/evolution/instances`: chaves do protocolo (sessões por contato, chaves de grupo,
    mapeamento LID/número, lista de dispositivos). **Nomes e conteúdo desses arquivos incluem
    identificadores (números) de contatos**; são indispensáveis para decifrar e manter a sessão.
- **Não há opção** para manter a sessão sem esses identificadores. O plano considera isso dentro de
  "somente o necessário para manter a sessão"; está destacado para o humano.
- **Alternativas rejeitadas**: Redis para as chaves (mesmos dados, um serviço a mais); alterar o
  código da Evolution (fork a manter).

## R4. Log sem dados pessoais nem QR (FR-015, FR-028)

- **Veredito**: **NÃO atendível só por configuração da Evolution; atendível com um filtro de saída**.
- **Evidência**:
  - `console.log(messageRaw)` incondicional em toda mensagem recebida, com conteúdo, nome e número
    (`EVO/src/api/integrations/channel/whatsapp/whatsapp.baileys.service.ts#L1481`). Há outros
    `console.log` incondicionais (chamadas `CB:call`, histórico sob demanda, `CACHE:` em
    `messages.update`).
  - `LOG_LEVEL` só afeta a classe `Logger` (`EVO/src/config/logger.config.ts`). O QR em texto é
    impresso pelo nível `LOG` (`...baileys.service.ts#L406-L411`); `LOG_BAILEYS` só afeta o pino.
  - Nenhuma escrita de log em arquivo foi encontrada; a saída é stdout/stderr.
- **Decisão**: imagem derivada `infra/evolution/Dockerfile` (`FROM` a imagem fixada) cujo ponto de
  entrada é um supervisor Node sem dependências (`log-guard.mjs`). Ele executa o comando original,
  captura **todo** stdout e stderr do processo e de seus filhos e **nunca repassa texto original**:
  emite apenas mensagens constantes de um vocabulário fechado e contadores
  ([contracts/log-guard.md](./contracts/log-guard.md)). Falha fechada: o que não é reconhecido é
  descartado. A configuração (`LOG_LEVEL=ERROR,WARN`, `LOG_BAILEYS=fatal`, `LOG_COLOR=false`) fica
  como segunda camada.
- **Custo aceito**: os logs da Evolution ficam pobres para depuração. Não há modo de log bruto.
- **Alternativas rejeitadas**: `logging.driver: none` (some o log exigido por FR-005 e `up --watch`
  ainda anexa à saída do contêiner); lista de bloqueio por padrões (falha aberta); fork da Evolution.
- **Outros componentes**: PostgreSQL com `log_statement=none`, `log_min_messages=log`,
  `log_min_error_statement=panic`, `log_error_verbosity=terse`,
  `log_parameter_max_length_on_error=0`. Na ordenação de `log_min_messages`, `LOG` fica acima de
  `ERROR`, o que suprime mensagens `ERROR` (que podem citar valores)
  ([PostgreSQL 17](https://www.postgresql.org/docs/17/runtime-config-logging.html)). nginx com
  `access_log off`. Backend registra somente mensagens constantes, inclusive em erro de parse (a
  mensagem de `JSON.parse` pode citar trecho do corpo).

## R5. Autenticação backend → Evolution

- **Decisão**: cabeçalho `apikey` com `AUTHENTICATION_API_KEY` (`EVO/src/api/guards/auth.guard.ts`).
  `AUTHENTICATION_EXPOSE_IN_FETCH_INSTANCES=false`, para o token da instância não ir nos avisos
  (`EVO/src/api/services/channel.service.ts`, `sendDataWebhook`).
- **Ensaio**: sem chave e com chave errada → `401`; chave correta → `200`. Permite distinguir
  "não autenticada" de "indisponível".

## R6. Autenticação e configuração dos webhooks

- A Evolution **não assina o corpo** dos webhooks. Oferece cabeçalhos configuráveis por instância e,
  com o cabeçalho especial `jwt_key`, um JWT HS256 de 10 minutos
  (`EVO/src/api/integrations/event/webhook/webhook.controller.ts#L77-L86`).
- **Decisão**: webhook **por instância** (não global) com cabeçalho estático `x-webhook-secret`
  (`WEBHOOK_SECRET`), comparado em tempo constante. A rota não é alcançável pelo host.
- **Motivo**: o JWT não cobre o corpo e a rede é interna; não justifica uma dependência. O webhook
  global não aceita cabeçalhos.
- Eventos assinados: `MESSAGES_UPSERT` e `CONNECTION_UPDATE`. `byEvents=false`, `base64=false`.
  O QR não é assinado: é obtido sob demanda.
- Ensaio: criação da instância com cabeçalho e eventos aceita e lida de volta em
  `/webhook/find/{instância}`.

## R7. Ciclo de vida da instância

Confirmado no ensaio (sem ler QR): `POST /instance/create` com `qrcode:true` devolve
`qrcode.base64` (data URL PNG); `GET /instance/connectionState/{n}` devolve `connecting`;
`GET /instance/connect/{n}` devolve o QR vigente; `DELETE /instance/logout/{n}` e
`DELETE /instance/delete/{n}` retornam sucesso; a remoção é assíncrona (logo após, o estado pode
vir como `close`; depois, `404`). Recriar nome existente → `403`. Instâncias `open`/`connecting`
reconectam sozinhas na subida (`EVO/src/api/services/monitor.service.ts`, `setInstance`).
A permanência da sessão após reinício e a chegada de avisos reais só se comprovam no roteiro manual.

## R8. Chamadas externas e telemetria (FR-029)

- `TELEMETRY_ENABLED=false` MUST ser explícito: ausente equivale a ligado
  (`env.config.ts#L880`) e enviaria rota e tipo de mensagem recebida a
  `log.evolution-api.com` (`sendTelemetry.ts`, `...baileys.service.ts#L1477`).
- Desligados: Sentry (DSN vazio), métricas, manager e docs, todas as integrações (filas, S3,
  chatbots, Chatwoot, websocket). `CHECKPOINT_DISABLE=1` e `NPM_CONFIG_UPDATE_NOTIFIER=false`
  silenciam verificações de Prisma e npm no arranque.
- Permanecem: ligação com o WhatsApp; consulta da versão do WhatsApp Web
  (`web.whatsapp.com/sw.js`, com alternativa nos metadados do Baileys no GitHub), sem dados de
  mensagem.
- A imagem embute um `.env` de exemplo com padrões permissivos (`Dockerfile#L23`); por isso toda
  chave relevante é definida explicitamente no compose.

## R9. Topologia e acesso pelo navegador

- **Decisão**: mesma origem. Só o serviço `web` publica porta (`127.0.0.1`); ele entrega a interface e
  repassa `/api/` ao backend. Redes separadas impedem `web` de alcançar Evolution e banco.
- **Motivo**: uma porta justificada, sem CORS, cookie `SameSite=Strict`.
- **Alternativa**: publicar o backend com CORS (segunda porta, mais superfície).

## R10. Acesso de operador

- **Decisão**: o segredo é trocado por um token opaco aleatório mantido em memória no backend,
  entregue em cookie `HttpOnly; SameSite=Strict; Path=/api`, validade de 8 horas. Requisições que
  alteram estado exigem o cabeçalho `x-requested-with: whatsapp-agent` (cookies não distinguem portas
  de `localhost`). Sem `Secure`, pois o acesso é HTTP em loopback.
- **Alternativas**: guardar o segredo no navegador (exposição); JWT (dependência e sem revogação).
- Reiniciar o backend exige novo login. Trocar o segredo = editar `.env` e subir de novo.

## R11. Registro de avisos

- **Decisão**: contagem por tipo e horários em arquivo JSON em volume do backend.
- **Motivo**: preserva dados locais ao parar e subir (US1, cenário 4) sem banco no backend.
- **Alternativas**: memória (perde no reinício); banco (dependência sem requisito).

## R12. Ferramentas e versões

| Item | Escolha | Observação |
|---|---|---|
| Node | `>=24.4.0 <25`; contêineres `node:24.23.0-alpine3.24` | local atual: 24.4.0 |
| pnpm | `12.8.1` (`packageManager` e Dockerfiles) | igual ao local |
| Docker / Compose | Engine `>=28`, Compose `>=2.38` | local: 28.3.2 / 2.38.2 |
| TypeScript | `6.0.3` | 7.x não é aceito por `typescript-eslint` 8.74.0 |
| NestJS | `12.6.3` (ESM); `reflect-metadata` `0.2.2`; `rxjs` `7.8.2` | |
| React | `19.3.1`; Vite `8.4.1`; `@vitejs/plugin-react` `6.3.1` | |
| Testes | Vitest `5.1.2`; `unplugin-swc` `2.0.0` + `@swc/core` `1.16.22` no backend; `node --test` em `infra` | |
| DOM de teste | `happy-dom` `21.0.4`, `@testing-library/react` `16.3.3` | `jsdom` 31 exige Node `^24.15` |
| Testes HTTP e de componentes | `supertest` `7.3.2`; `@testing-library/dom` `10.4.2`; `vite` `8.4.1` também no backend | |
| Tipos | `@types/node` `24.19.4`; `@types/express` `5.0.6`; `@types/supertest` `7.2.1`; `@types/react` `19.3.3`; `@types/react-dom` `19.3.0` | somente desenvolvimento |
| Lint | ESLint `10.16.0`, `@eslint/js` `10.0.1`, `typescript-eslint` `8.74.0`, `globals` `17.15.0` | |
| Web servidor | `nginx:1.30.8-alpine` | |
| Banco | `postgres:17.12-alpine3.24` | |

- Resolução ensaiada em workspace descartável com `engineStrict: true` e Node 24.4.0: 297 pacotes,
  nenhum com `engines.node` incompatível. Compilação e testes reais ainda não foram ensaiados.
- `engineStrict` faz a instalação falhar com Node fora da faixa
  ([pnpm](https://pnpm.io/package_json#engines)).
- Compose watch exige serviços com `build`; `up --watch` sincroniza ou reconstrói
  ([Docker](https://docs.docker.com/compose/how-tos/file-watch/)).

## R13. Modo de desenvolvimento

- **Decisão**: `compose.dev.yaml` com `develop.watch` (sincroniza código; reconstrói quando
  manifestos ou lockfile mudam). Vite com HMR; backend com `tsc --watch` e `node --watch`.
- **Alternativas**: montar o repositório no contêiner (conflito de `node_modules` entre macOS e
  Linux); rodar web e backend no host (quebra o "1 comando").

## R14. Nomes dos scripts da raiz e comandos nativos do pnpm

- **Problema**: `pnpm pipeline` aciona um comando nativo do pnpm 12.8.1, não o script
  (`ERR_PNPM_NO_PIPELINES` no repositório; o nativo tenta instalar dependências antes).
- **Verificação** (2026-12-05, projeto descartável, `pnpm <nome>` para cada script): `lint`, `test`,
  `build`, `verify`, `dev`, `env:up`, `env:dev`, `env:ps`, `env:logs`, `env:down`, `env:clean`,
  `check:env`, `check:secrets` e `check:retention` executam o script. Só `pipeline` colide;
  `pnpm run pipeline` executa o script.
- **Decisão**: manter o nome do script e documentar sempre `pnpm run pipeline`; o teste de
  documentação (T052) reprova a forma sem `run` em `README.md` e `docs/`.
- **Motivo**: o nome acompanha o termo do spec (FR-019), sem mudar código já testado.
- **Alternativas**: renomear o script (evita o esquecimento do `run`, mas troca o termo e exige
  alterar código e testes); `pipelines:` no `pnpm-workspace.yaml` (recurso nativo de outra semântica,
  acoplado à versão do pnpm).
- Atualizar o pnpm exige repetir esta verificação.

## Riscos externos

- A Evolution usa `baileys 7.0.0-rc.9` e protocolo não oficial: o WhatsApp pode quebrar o pareamento
  ou restringir o número. O QR é gerado hoje; a leitura com número real não foi ensaiada.
