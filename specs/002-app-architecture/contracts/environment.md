# Contrato: configuração, compose e comandos

Acrescenta ao [contrato da 001](../../001-project-boilerplate/contracts/environment.md). O que não é
citado permanece.

## Configuração

| Item | Obrigatório | Segredo | Usado por | Exemplo | Regra |
|---|---|---|---|---|---|
| `APP_DB_PASSWORD` | sim | sim | backend, appdb | `CHANGE_ME_app_db_password` | mesmas regras dos demais segredos; sem `$`; trocar depois somente por `pnpm env:rotate` |

Nenhum outro item novo. Interpolação obrigatória: `${APP_DB_PASSWORD:?defina APP_DB_PASSWORD no .env}`.
`infra/scripts/preflight.mjs` inclui o item em `SECRETS` (e portanto `check:secrets` o procura).

## Compose

Serviço novo:

```yaml
appdb:
  build: { context: ., dockerfile: infra/appdb/Dockerfile }
  init: true
  command: [postgres, ...os mesmos parâmetros de log do serviço postgres]
  environment:
    POSTGRES_USER: appdb_admin
    POSTGRES_DB: postgres
    POSTGRES_INITDB_ARGS: "--auth-local=trust --auth-host=scram-sha-256"
    APP_DB_PASSWORD: "${APP_DB_PASSWORD:?...}"
  volumes: [appdb_data:/var/lib/postgresql/data]
  networks: [storage]
  healthcheck: { test: ["CMD", "/appdb/provisioned.sh"], interval: 2s, timeout: 2s, retries: 3, start_period: 165s }
  restart: unless-stopped
```

Alterações:

- `backend`: `APP_DB_PASSWORD`, `APP_DB_HOST: appdb`; redes `edge`, `integration`, `storage`; volume
  `backend_data:/data:ro`; **sem** `depends_on`; healthcheck em `/health/ready` com intervalo 2 s,
  limite 2 s, 3 tentativas, `start_period` 165 s.
- `web`: `depends_on.backend.condition: service_started`.
- redes: `storage` com `internal: true`; volumes: `appdb_data`.
- `postgres` e `evolution`: sem alteração.

## Scripts do `appdb` (`infra/appdb/`)

| Arquivo | Comportamento |
|---|---|
| `Dockerfile` | `FROM postgres:17.12-alpine3.24`; copia os scripts para `/appdb/` com permissão de leitura e execução independente do host; `ENTRYPOINT ["/appdb/start.sh"]` |
| `start.sh` | gera `POSTGRES_PASSWORD` aleatória; dispara `provision.sh` desacoplado; `exec docker-entrypoint.sh "$@"` |
| `provision.sh` | espera TCP local; por soquete: cria `app_backend` (`LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION`) **somente se não existir**, cria o banco `app` com esse dono se não existir, `REVOKE CONNECT, TEMPORARY ON DATABASE app FROM PUBLIC`, `ALTER ROLE appdb_admin PASSWORD NULL`; repete a cada 2 s até o sucesso; só mensagens constantes |
| `provisioned.sh` | sai 0 se usuário e banco existem com o dono correto e o servidor aceita TCP; sem gerar erro no log do servidor |
| `rotate.sh` | por soquete: `ALTER ROLE app_backend PASSWORD` com o valor de `APP_DB_PASSWORD` do contêiner; saída constante; código diferente de zero em falha |

## Comandos

| Comando | Efeito |
|---|---|
| `pnpm env:up` | preflight; `docker compose build`; imprime `env: imagens construídas`; `docker compose up --detach --wait --wait-timeout 175`; em falha, mostra o estado de cada parte |
| `pnpm env:rotate` | preflight; `compose up --build --detach --wait appdb`; `compose exec -T appdb /appdb/rotate.sh`; depois a mesma sequência de `env:up`; para na primeira falha |
| `pnpm check:env` | também: parte `appdb`, rede `storage` interna, volume `appdb_data`, `backend_data` somente leitura, nenhum par proibido com rede em comum, e cada senha de banco presente somente nas partes permitidas |
| `pnpm check:secrets` | também: logs de `appdb` e o segredo novo |
| `pnpm check:retention` | também: o armazenamento da aplicação (ver [storage.md](./storage.md#conferência-de-retenção)) |
| `pnpm test:storage` | `node infra/verify/storage.mjs` |
| `pnpm test:browser` | suíte de navegador de `apps/web` |
| `pnpm test:environment` | `node infra/verify/environment.mjs [cenário...]` |
| `pnpm verify:real` | os três anteriores, nessa ordem |

`env:*` e `check:*` continuam funcionando só com Node e Docker.

Instalação do navegador de teste (uma vez):
`pnpm --filter @whatsapp-agent/web exec playwright install --only-shell chromium`.

## Cenários de `test:environment`

Usa somente os projetos compose `whatsapp-agent-verify*`, `.env` sintético gerado em diretório
temporário (passado por `--env-file`/ambiente, sem tocar o `.env` do repositório), portas próprias, e
remove seus contêineres, volumes e imagens ao terminar, também em falha. Confere o espaço livre em
disco antes de começar (mínimo 1,5 GB). Nunca imprime valores de segredo.

| Cenário | Prova |
|---|---|
| `atualizacao` | US2.1, US2.2, US2.14, FR-022, SC-005: ambiente do commit `ca4af61` com instância sintética da integração e avisos; sobe o código atual com um item novo; dados, instância e arquivo preservados; sem duplicar após reinício; isolamento (US2.11, SC-012); troca de credencial |
| `novo` | US2.3, US2.4, US2.11, US2.12, US2.15, US2.16, SC-006, SC-012: ambiente limpo, 100 avisos simultâneos, 10 ciclos de parar e subir, isolamento, dado plantado, `check:env`, `check:secrets`, `check:retention`, limpeza |
| `indisponibilidade` | US2.7, US2.8, US2.9, US2.13, SC-007: parar e religar o `appdb`; reiniciar o backend sem ele; registro antigo ilegível |
| `prazo` | US2.6, US2.10, FR-026: armazenamento atrasado em 150 s com sucesso; nunca disponível com falha em até 180 s após `env: imagens construídas` |
| `credencial` | FR-020, US2.5, US2.6: item ausente nomeado; valor alterado sem o procedimento falha em até 180 s identificando o backend, com contagens, versão e hash da senha inalterados; valor restaurado volta saudável |

O atraso do cenário `prazo` vem de `infra/verify/compose.delay.yaml`, aplicado por `COMPOSE_FILE`.
