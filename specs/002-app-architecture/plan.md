# Implementation Plan: Arquitetura da Aplicação

**Branch**: `feat/002-app-architecture` | **Date**: 2026-12-05 | **Spec**: [spec.md](./spec.md)

**Input**: `specs/002-app-architecture/spec.md` (aprovado pelo Auditor no commit `576c5e1`)

## Summary

A web e o backend passam a ser organizados por área funcional (estado, operador, sessão, avisos), com
regras de dependência verificadas por teste. A interface fala inglês e espanhol a partir de catálogos
tipados próprios, usa Tailwind com componentes no padrão shadcn/ui e cores definidas em um único
arquivo. O backend ganha um armazenamento próprio em uma **segunda instância PostgreSQL** (`appdb`),
em rede interna própria, preparada pelo próprio backend com etapas versionadas; o registro de avisos
migra para ela, com importação única do arquivo antigo. A instância da Evolution não é alterada.

Detalhes e alternativas: [research.md](./research.md). Contratos: [contracts/](./contracts/).

## Technical Context

**Language/Version**: TypeScript 6.0.3; Node `>=24.4.0 <25`

**Primary Dependencies**: as da 001 (NestJS 12.6.3, React 19.3.1, Vite 8.4.1) e as novas da tabela
"Dependências e serviços novos"

**Storage**: PostgreSQL 17.12, duas instâncias: `postgres` (Evolution, inalterada) e `appdb`
(aplicação, nova). O arquivo `notices.json` fica preservado, somente leitura

**Testing**: Vitest 5.1.2 e `node --test` (`pnpm test`, sem Docker, rede ou `.env`);
`pnpm test:storage` (PostgreSQL real), `pnpm test:browser` (navegador real) e
`pnpm test:environment` (ambiente completo)

**Target Platform**: Docker Engine >= 28 e Compose >= 2.38 em macOS ou Linux (amd64/arm64)

**Project Type**: aplicação web em monorepo

**Performance Goals**: consulta de estado, consulta e recebimento de avisos em até 4 s; página reflete
o armazenamento em até 20 s; recuperação em até 30 s; subida impossível falha em até 3 min após o
build; subida seguinte em até 2 min; mudança em modo de desenvolvimento em até 10 s; troca de idioma
em até 1 s

**Constraints**: nenhum dado pessoal ou segredo em log; uma única porta publicada, em loopback;
nenhum recurso de terceiros no navegador; dados da 001 preservados

**Scale/Scope**: um operador, um número, uma máquina

**Ambiente de desenvolvimento atual**: cerca de 4,4 GB livres em disco. Ver "Orçamento de disco".

## Constitution Check

| Princípio | Situação | Como é atendido |
|---|---|---|
| I. Segredos Protegidos | PASS | um segredo novo (`APP_DB_PASSWORD`), obrigatório, com exemplo fictício, recusado na subida, coberto por `check:secrets`; sem credencial administrativa em configuração; nada em build, bundle, resposta ou log |
| II. Privacidade das Mensagens | PASS | o armazenamento guarda somente tipo, horário e quantidade; conferência de retenção cobre a nova instância; logs do `appdb` com os mesmos parâmetros do `postgres`; fixtures sintéticas; `/api/health` só informa disponibilidade |
| III. Fronteiras | PASS | `backend` → `appdb` declarado abaixo; web não alcança armazenamento; redes separadas; nenhuma porta nova no ambiente; a porta temporária de `test:storage` é justificada abaixo |
| IV. Testes | PASS | todo comportamento com teste antes; infraestrutura com comando e resultado esperado; sem WhatsApp, IA ou segredo real |
| V. Ambiente Reproduzível | PASS | versões exatas e lockfile; imagens com tag explícita; Node 24; navegador de teste instalado por comando documentado; nenhum passo manual no armazenamento |
| VI. Simplicidade | PASS | cada dependência e serviço novo declarado com o requisito; sem ORM, biblioteca de migração, de i18n, de rotas ou de estado; sem estrutura para features futuras |

Reavaliado após o desenho (Phase 1): sem violações. Nenhum arquivo em `.claude/`, a constitution e
nenhum `CLAUDE.md` são alterados.

## Desenho macro

### Partes

| Parte | Imagem | Responsabilidade | Porta interna | Redes | Volumes |
|---|---|---|---|---|---|
| `web` | build: `node:24.23.0-alpine3.24` → `nginx:1.30.8-alpine` | entrega a interface e repassa `/api/` | 8080 | `edge` | - |
| `backend` | build: `node:24.23.0-alpine3.24` | estado, operador, sessão, avisos; prepara e usa o armazenamento | 3000 | `edge`, `integration`, `storage` | `backend_data` → `/data` (**somente leitura**) |
| `evolution` | derivada de `evoapicloud/evolution-api:v2.3.8@sha256:b2712c06...` | integração de WhatsApp | 8080 | `integration`, `data` | `evolution_instances` → `/evolution/instances` |
| `postgres` | `postgres:17.12-alpine3.24` (definição **inalterada**) | persistência da Evolution | 5432 | `data` (`internal`) | `postgres_data` |
| `appdb` (nova) | build `infra/appdb/Dockerfile`: derivada de `postgres:17.12-alpine3.24` | armazenamento da aplicação; cria o usuário e o banco do backend | 5432 | `storage` (`internal`) | `appdb_data` → `/var/lib/postgresql/data` |

### Comunicações permitidas

As da 001 permanecem. Nova:

| Quem inicia → destino | Finalidade | Protocolo | Autenticação |
|---|---|---|---|
| `backend` → `appdb` | preparar a estrutura, importar o registro antigo, gravar e consultar avisos, conferir disponibilidade | protocolo do PostgreSQL (TCP 5432), rede `storage` interna, sem TLS | usuário `app_backend` e senha `APP_DB_PASSWORD` (SCRAM-SHA-256) |

### Comunicações proibidas

Navegador ou `web` → `evolution`, `postgres` ou `appdb`; `backend` → `postgres` (banco da integração);
`evolution` → `appdb`; host → `backend`, `evolution`, `postgres` ou `appdb`. Nenhum par proibido
compartilha rede. `docs/architecture.md` passa a declarar assim (FR-030).

### Portas publicadas

No ambiente, somente `127.0.0.1:${WEB_PORT:-8080}`, como na 001.

Exceção de teste, fora do ambiente: `infra/verify/compose.storage.yaml` (usado só por
`pnpm test:storage`) publica o `appdb` em porta efêmera de `127.0.0.1`, em projeto compose próprio,
com credencial sintética, e o destrói ao terminar. Justificativa: rodar a suíte contra PostgreSQL real
sem construir outra imagem com dependências de desenvolvimento (disco).

## Isolamento e credenciais (FR-019, FR-020)

**Decisão**: instância PostgreSQL separada. A instância da Evolution não é tocada: o usuário
`evolution` continua superusuário dela, o volume criado pela 001 não é modificado e não há passo de
adequação sobre ele.

O isolamento tem três camadas, nos dois sentidos e igual em ambiente novo ou atualizado:

1. **Credenciais**: cada usuário só existe na própria instância. `evolution`/`POSTGRES_PASSWORD` não
   autentica no `appdb`; `app_backend`/`APP_DB_PASSWORD` não autentica no `postgres`.
2. **Rede**: `evolution` não tem rede em comum com `appdb`; `backend` não tem rede em comum com
   `postgres`.
3. **Configuração**: `POSTGRES_PASSWORD` só chega a `postgres` e `evolution`; `APP_DB_PASSWORD` só a
   `appdb` e `backend`.

`pnpm test:environment` demonstra a camada 1 a partir de dentro de cada rede (sem depender da camada
2), com controle positivo (a credencial correta funciona pelo mesmo caminho), em ambiente novo e em
ambiente criado pelo código da 001 (SC-012).

**Segredos novos**: somente `APP_DB_PASSWORD`. **Não há credencial administrativa em configuração.**
O superusuário do `appdb` (`appdb_admin`) é criado com senha aleatória descartável, que é anulada em
seguida (`PASSWORD NULL`): ele só é utilizável pelo soquete local **dentro** do contêiner `appdb`.

| Etapa que exige poderes administrativos | Quem executa | Quando | Recuperação |
|---|---|---|---|
| criar a instância e o superusuário | imagem oficial do PostgreSQL | volume vazio | comportamento da própria imagem; nenhum script nosso roda nessa fase |
| criar `app_backend` e o banco `app` (idempotente) | `infra/appdb/provision.sh`, dentro do `appdb` | a cada início do `appdb` | repete a cada 2 s até conseguir; refeito a cada reinício; sem intervenção |
| trocar a senha do backend | `infra/appdb/rotate.sh`, dentro do `appdb` | somente por `pnpm env:rotate` | repetível |
| conferir retenção | `pnpm check:retention`, via `compose exec appdb psql` | sob demanda | repetível |

As etapas de evolução da estrutura e a importação **não** exigem poderes administrativos: o
`app_backend` é dono do banco `app` e as executa.

**Falha das etapas administrativas não impede o backend de responder**: o `backend` não tem
`depends_on` do `appdb`; ele escuta antes de preparar o armazenamento, que é tentado em segundo plano.
Se o provisionamento falhar, o `appdb` fica não saudável, o backend recusa as operações de
armazenamento e permanece não saudável, e tudo converge sozinho quando a causa some.

**Valor alterado sem o procedimento**: o provisionamento **nunca** altera a senha de um usuário
existente. Mudar `APP_DB_PASSWORD` no `.env` e subir resulta em falha de autenticação, subida
reprovada e nenhum dado alterado; restaurar o valor antigo volta a funcionar. Verificado por
`pnpm test:environment` (cenário `credencial`).

**Troca de credencial** (`pnpm env:rotate`, documentado no README): editar `APP_DB_PASSWORD` no `.env`
e executar o comando, que recria o `appdb`, aplica a senha nova pelo soquete local e sobe o ambiente.
A senha antiga deixa de valer; volumes da aplicação e da Evolution são preservados.

## Armazenamento no backend (FR-021 a FR-026)

Contrato completo em [contracts/storage.md](./contracts/storage.md).

- Cliente `pg`, sem ORM. Etapas versionadas em `apps/backend/src/storage/migrations/` (módulos TS),
  aplicadas por um executor próprio: uma transação por etapa, trava consultiva, recusa de versão mais
  nova **antes** de qualquer alteração.
- Etapas: 1 cria `notice`; 2 importa `notices.json` (a importação fica registrada na mesma transação:
  exatamente uma vez). Arquivo ausente ou inválido: etapa concluída sem registros. Erro de leitura:
  etapa desfeita e pendente.
- Preparação em segundo plano, repetida a cada 2 s, cada tentativa limitada a 10 s. Causa permanente
  também é repetida (até ser corrigida), com mensagem constante no log só quando a causa muda.
- Toda operação de uso (estado, consulta, gravação) tem prazo único de **3,5 s**: resposta lenta dentro
  do prazo é sucesso (FR-024 prevalece na leitura do caso de borda "armazenamento lento"). Não há
  limite menor que o prazo (nem `statement_timeout` curto).
- Gravação em transação explícita (`BEGIN`, soma atômica, `COMMIT`), enviando cada comando só depois
  da resposta do anterior e dentro do prazo. Estourado o prazo, a conexão é destruída: nada fica em
  fila para ser executado depois. O resultado só é incerto se o prazo estourar após o envio do
  `COMMIT`.
- `/health/ready` responde 200 depois da primeira preparação desde o início do processo e continua
  200 em indisponibilidades posteriores; é a verificação de saúde do contêiner.

## Subida, saúde e o prazo de 3 minutos (FR-026)

Hoje o backend ficaria não saudável em cerca de 55 s e o `up --wait` reprovaria cedo demais. Novo
ajuste:

| Item | Valor |
|---|---|
| verificação do `backend` | `GET /health/ready`, intervalo 2 s, limite 2 s, 3 tentativas, `start_period` **165 s** |
| verificação do `appdb` | `provisioned.sh` (usuário e banco existem), mesmos tempos |
| `env.mjs up` | `compose build`, mensagem `env: imagens construídas`, `compose up --detach --wait --wait-timeout 175` |
| `web` `depends_on` | `backend` com `service_started` (antes `service_healthy`): a interface sobe mesmo sem armazenamento |
| `web` e `evolution` | tempos inalterados |

Resultado: armazenamento acessível até cerca de 160 s após o build leva a subida ao sucesso; sem
armazenamento preparável, o contêiner é declarado não saudável por volta de 171 a 175 s, com
`--wait-timeout` como teto, sempre antes de 180 s. Os dois lados são testados em
`pnpm test:environment` (atraso de 150 s com sucesso; nunca disponível com falha em até 180 s).

## Interface web

Contrato completo em [contracts/ui.md](./contracts/ui.md).

- **Idiomas**: catálogos tipados `en` e `es` e um contexto React próprio; datas e números com `Intl`.
  Estados e alertas são guardados como chaves, nunca como texto traduzido.
- **Aparência**: Tailwind 4 (`@tailwindcss/vite`), componentes no padrão shadcn/ui copiados para
  `src/shared/ui/`. Paleta padrão do Tailwind desligada; cores somente em
  `src/shared/theme/tokens.css`; exceção única e declarada: fundo branco do QR code.
- **Responsividade**: uma coluna com largura máxima; controles com 44 px abaixo de 768 px.
- **Fontes e ícones**: fontes do sistema; sem biblioteca de ícones; nada externo.

## Organização e regras de dependência (FR-001 a FR-003)

Contrato em [contracts/ui.md](./contracts/ui.md#organização) e, para o backend,
[contracts/storage.md](./contracts/storage.md#organização-do-backend). Documentação de uso:
`docs/organization.md`. Verificação: `infra/test/boundaries.test.mjs`, dentro de `pnpm test`.

## Verificações (FR-029)

| Comando | Precisa de | Cobre |
|---|---|---|
| `pnpm test` | só dependências instaladas | unidades, API com armazenamento falso, interface em happy-dom, regras de dependência, cores, catálogo, contraste, configuração do compose por texto |
| `pnpm test:storage` | Docker | etapas, versão mais nova, importação, concorrência, prazos, reconexão, credencial recusada |
| `pnpm test:browser` | navegador de teste | larguras 320/768/1280/1920 nos dois idiomas, QR, alvos de toque, teclado, contraste renderizado, mesma origem, token alterado |
| `pnpm test:environment` | Docker, ambiente completo | atualização a partir da 001, isolamento, indisponibilidade e recuperação, prazos de subida, credenciais, ciclos de parada |

`pnpm verify:real` executa os três últimos. Sequência antes do PR: `pnpm run pipeline`,
`pnpm check:env`, `pnpm check:secrets`, `pnpm check:retention`, `pnpm verify:real`.

## Orçamento de disco

Há cerca de 4,4 GB livres. Regras obrigatórias para quem implementar e revisar:

1. Antes de qualquer build ou download, conferir `df -h /`: abaixo de **1,5 GB** livres, parar e
   reportar BLOQUEADO.
2. Todo comando de ambiente em desenvolvimento usa `COMPOSE_PROJECT_NAME=whatsapp-agent-002`. Os
   volumes `whatsapp-agent_*` (instalação da 001 nesta máquina) **não** são usados, alterados nem
   apagados.
3. Proibido `docker system prune`, `docker builder prune`, `docker image prune` e `docker volume
   prune`. Remover somente imagens, contêineres e volumes dos projetos `whatsapp-agent-002`,
   `whatsapp-agent-storage-test` e `whatsapp-agent-verify`. Não apagar caches do pnpm ou do navegador.
4. `appdb` deriva de uma imagem já presente (camada nova de poucos KB).
5. Navegador de teste: `@playwright/test` 1.63.0 usa o `chromium-headless-shell` revisão 1243, já
   presente no cache desta máquina; em máquina limpa, o comando documentado o baixa (cerca de 200 MB).
6. Não gravar vídeos, rastros ou capturas na suíte de navegador.

## Dependências e serviços novos (constitution VI)

| Item | Versão | Onde | Requisito |
|---|---|---|---|
| serviço `appdb` (imagem derivada) | base `postgres:17.12-alpine3.24` | compose | FR-019, FR-027 |
| `pg` | 8.23.1 | backend | FR-019 |
| `@types/pg` | 8.23.1 | backend (dev) | FR-019 |
| `tailwindcss`, `@tailwindcss/vite` | 4.3.5 | web | FR-012, FR-014 (`docs/produto.md`) |
| `class-variance-authority` | 0.7.1 | web | FR-014 (shadcn/ui) |
| `clsx` | 2.1.1 | web | FR-014 (shadcn/ui) |
| `tailwind-merge` | 3.7.1 | web | FR-014 (shadcn/ui) |
| `@playwright/test` | 1.63.0 | web (dev) | FR-029, SC-003 |

Não entram: ORM, biblioteca de migração, de i18n, de rotas, de estado ou de ícones, Radix.

## Project Structure

### Documentation (this feature)

```text
specs/002-app-architecture/
├── spec.md  plan.md  research.md  data-model.md  quickstart.md  tasks.md
├── contracts/ (environment.md, http-api.md, storage.md, ui.md)
└── checklists/
```

### Source Code (repository root)

```text
apps/web/
├── src/
│   ├── main.tsx
│   ├── app/                 # moldura e composição das áreas
│   ├── features/            # status, operator, session, notices (cada uma com index.ts)
│   └── shared/              # api, i18n, theme, ui, alerts, polling
├── test/                    # vitest (happy-dom)
├── browser/                 # playwright
├── playwright.config.ts
└── components.json
apps/backend/
├── src/
│   ├── main.ts  app.ts  app.module.ts
│   ├── features/            # status, operator, session, notices (cada uma com index.ts)
│   ├── integrations/evolution/
│   ├── storage/             # única parte que usa `pg` e SQL
│   └── shared/              # config, log, falhas, comparação de segredos
├── test/                    # vitest sem Docker
└── test-storage/            # vitest contra PostgreSQL real
infra/
├── appdb/                   # Dockerfile, start.sh, provision.sh, provisioned.sh, rotate.sh
├── evolution/               # inalterada
├── scripts/                 # env:* e check:*
├── test/                    # node --test
└── verify/                  # test:storage e test:environment
docs/organization.md  docs/glossary.md
```

**Structure Decision**: organização por área funcional nas duas aplicações, sem pacote compartilhado
entre elas.

## Riscos

| Risco | Tratamento |
|---|---|
| `pg` emite `error` em conexão ociosa derrubada e o `main.ts` encerra em exceção não tratada | tratadores no pool e nas conexões; teste real que para o `appdb` com o backend ocioso |
| prazo de 3 min próximo do limite em máquina lenta | folga acima; teste dos dois lados |
| falta de disco | orçamento acima |
| criar instância sintética na Evolution sem conectar pode exigir rede | no cenário de atualização, se a criação falhar, inserir a linha sintética por SQL e registrar em `docs/decisoes.md` |

## Complexity Tracking

Sem exceções à constitution.
