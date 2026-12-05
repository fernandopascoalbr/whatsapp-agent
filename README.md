# WhatsApp Agent

Base do projeto: interface web (React), backend (NestJS), integração de WhatsApp (Evolution API) e
PostgreSQL, em um ambiente local com docker-compose.

- [Desenho macro](docs/architecture.md): partes, comunicações permitidas e proibidas, portas, saúde,
  modos e retenção.
- [Organização da aplicação](docs/organization.md): onde fica cada coisa, o que pode depender de quê
  e como acrescentar tela, operação, mensagem, cor e dado.
- [Glossário](docs/glossary.md): termos em inglês e espanhol usados na interface.
- [Pareamento e desconexão](docs/whatsapp-pairing.md): **leia antes de parear um número.** Mensagens
  reais passam por este ambiente.
- Desenvolvimento pelos agentes (`/coordenar`): [produto](docs/produto.md),
  [roadmap](docs/roadmap.md), [decisões](docs/decisoes.md),
  [validação final](docs/validacao-final.md) e [relatórios](reports/README.md).

## Pré-requisitos

| Ferramenta | Versão |
|---|---|
| Git | qualquer versão recente |
| Node.js | `>=24.4.0 <25` (recomendado: o Node 24 mais recente) |
| pnpm | `12.8.1` (`npm install -g pnpm@12.8.1`) |
| Docker Engine e Docker Compose | Engine `>=28`, Compose `>=2.38`, com o Docker em execução |

Sistemas previstos: macOS ou Linux (amd64 ou arm64). Máquina de referência para os tempos esperados:
4 CPUs e 4 GB de memória para o Docker, 5 GB de disco livre e internet de 50 Mbps ou mais.

## Do clone ao ambiente no ar

Todos os comandos rodam na raiz do repositório.

1. Clone o repositório e entre na pasta.
2. Instale as dependências travadas:

   ```bash
   pnpm install --frozen-lockfile
   ```

3. Crie a configuração local:

   ```bash
   cp .env.example .env
   ```

4. Edite o `.env` e troque os **cinco segredos** (`OPERATOR_SECRET`, `EVOLUTION_API_KEY`,
   `WEBHOOK_SECRET`, `POSTGRES_PASSWORD` e `APP_DB_PASSWORD`). Gere um valor diferente para cada um:

   ```bash
   openssl rand -hex 32
   ```

5. Suba o ambiente:

   ```bash
   pnpm env:up
   ```

   O comando constrói as imagens e só termina quando as quatro partes estão saudáveis. A primeira
   subida baixa imagens e demora alguns minutos.

6. Confira e abra a interface:

   ```bash
   pnpm env:ps
   ```

   As partes `web`, `backend`, `evolution` e `postgres` aparecem como `healthy`. Abra
   `http://localhost:8080`. Para o acesso de operador, informe o valor de `OPERATOR_SECRET`.

## Configuração

O `.env` é ignorado pelo git. Nunca o versione.

| Item | Obrigatório | Para quê |
|---|---|---|
| `OPERATOR_SECRET` | sim (segredo) | acesso de operador na interface |
| `EVOLUTION_API_KEY` | sim (segredo) | chave da Evolution API, usada pelo backend |
| `WEBHOOK_SECRET` | sim (segredo) | autentica os avisos que a Evolution envia ao backend |
| `POSTGRES_PASSWORD` | sim (segredo) | senha do banco da Evolution; somente `A-Z a-z 0-9 _ -` |
| `APP_DB_PASSWORD` | sim (segredo) | senha do armazenamento da aplicação, usada pelo backend e pelo `appdb` |
| `WEB_PORT` | não (padrão `8080`) | porta da máquina, somente em `127.0.0.1`, de 1024 a 65535 |

- Valores que começam com `CHANGE_ME` são recusados, e nenhum valor pode conter o caractere cifrão.
- Variáveis definidas no shell têm precedência sobre o `.env`.
- `pnpm env:up` e `pnpm env:dev` conferem a configuração antes de tudo e citam, pelo nome, cada item
  ausente ou inválido.
- Os demais comandos `env:*` também exigem o `.env` com os itens obrigatórios preenchidos.

**Alterar `WEBHOOK_SECRET`**: o segredo é entregue à Evolution na criação da sessão. Depois de
alterar, rode `pnpm env:up`, desconecte e pareie novamente.

**Alterar `POSTGRES_PASSWORD`**: a senha só vale na criação do volume do banco. Depois de alterar,
rode `pnpm env:clean` e `pnpm env:up`. A limpeza apaga todos os dados locais, inclusive a sessão.

**Não compartilhe** a saída de `docker compose config` nem de `docker inspect`: elas mostram os
segredos da sua configuração.

## Comandos

### Ambiente

| Comando | Efeito |
|---|---|
| `pnpm env:up` | constrói e sobe a aplicação (execução construída); termina com o ambiente saudável ou falha citando a parte |
| `pnpm env:dev` | sobe no modo de desenvolvimento e fica anexado ao terminal |
| `pnpm env:rotate` | aplica a senha nova de `APP_DB_PASSWORD` no armazenamento e sobe o ambiente |
| `pnpm env:ps` | estado e saúde de cada parte |
| `pnpm env:logs` | logs; para uma parte só: `pnpm env:logs backend` |
| `pnpm env:down` | para e remove os contêineres; **preserva** os dados |
| `pnpm env:clean` | remove contêineres e volumes: **apaga todos os dados locais** |

### Instalação, verificação e build

| Comando | Efeito |
|---|---|
| `pnpm install --frozen-lockfile` | instala exatamente o travado; falha com lockfile desatualizado ou Node fora da faixa |
| `pnpm lint` | verifica o estilo |
| `pnpm test` | roda os testes; não precisa de Docker, rede nem `.env` |
| `pnpm build` | constrói as aplicações e confere a sintaxe de `infra` |
| `pnpm verify` | `lint`, `test` e `build`, nessa ordem |
| `pnpm run pipeline` | instalação travada, `verify` e `env:up`; para na primeira falha |

No último comando o `run` é **obrigatório**: `pipeline` também é um comando nativo do pnpm, que tem
precedência sobre o script do projeto e falha sem executá-lo. O pipeline é somente local: não há
serviço remoto de verificação ou publicação.

### Conferências

| Comando | Efeito | Precisa de |
|---|---|---|
| `pnpm check:env` | confere portas, redes, imagens, volumes e chaves de retenção do compose | Docker |
| `pnpm check:secrets` | procura os valores dos segredos nos logs e no que a interface serve, e arquivos `.env*` nas imagens; informa só nome e local | ambiente no ar |
| `pnpm check:retention` | confirma que nada além do permitido foi gravado | ambiente no ar |

Antes de abrir um PR: `pnpm run pipeline`, `pnpm check:env` e `pnpm check:secrets`.

## Desenvolvimento

```bash
pnpm env:dev
```

- Mudanças em `apps/web/src`, `apps/web/index.html` e `apps/backend/src` valem sozinhas em segundos.
- O reinício do backend encerra os acessos de operador: entre novamente.
- Use `pnpm env:ps` e `pnpm env:logs` em outro terminal. Para sair, `Ctrl+C`; depois,
  `pnpm env:down`.
- **Dependência alterada**: depois de mudar um `package.json`, rode `pnpm install` para atualizar o
  `pnpm-lock.yaml`. O modo de desenvolvimento então reconstrói a imagem. Use versões exatas.
- Mudanças em `infra`, nos arquivos compose ou no `.env`: reinicie o `pnpm env:dev`.

Na execução construída (`pnpm env:up`), nenhuma mudança vale até um novo `pnpm env:up`.

## Problemas comuns

- **Porta ocupada**: a subida falha citando `127.0.0.1:8080`. Defina outra porta em `WEB_PORT` no
  `.env`, rode `pnpm env:up` e abra o endereço com a nova porta. Não é preciso alterar arquivos
  versionados.
- **Uma parte não fica saudável**: veja `pnpm env:ps` e `pnpm env:logs` com o nome da parte. Os logs
  da `evolution` são filtrados e trazem pouca informação, por desenho.
- **Integração não autenticada na página**: confira `EVOLUTION_API_KEY` e rode `pnpm env:up`.
- **Pareamento**: veja o [roteiro](docs/whatsapp-pairing.md).
