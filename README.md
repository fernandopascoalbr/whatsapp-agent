# WhatsApp Agent

Interface web (React, em inglês e espanhol) com login por conta, backend (NestJS) com armazenamento
próprio em PostgreSQL, integração de WhatsApp (Evolution API) e o banco dela, em um ambiente local
com docker-compose.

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
4 CPUs e 4 GB de memória para o Docker, 5 GB de disco livre e internet de 50 Mbps ou mais. As
verificações reais (`pnpm verify:real`) exigem ao menos 1,5 GB livres além disso e o navegador de
teste, instalado uma vez (cerca de 200 MB; não baixa se já houver):

```bash
pnpm --filter @whatsapp-agent/web exec playwright install --only-shell chromium
```

O instalador do Playwright também **apaga do cache da máquina** as versões de navegador que nenhuma
instalação registrada usa, inclusive de outros projetos. Para preservá-las, rode o comando com
`PLAYWRIGHT_SKIP_BROWSER_GC=1`.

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

4. Edite o `.env` e troque os **quatro segredos** (`EVOLUTION_API_KEY`, `WEBHOOK_SECRET`,
   `POSTGRES_PASSWORD` e `APP_DB_PASSWORD`). Gere um valor diferente para cada um:

   ```bash
   openssl rand -hex 32
   ```

5. Suba o ambiente:

   ```bash
   pnpm env:up
   ```

   O comando constrói as imagens e só termina quando as cinco partes estão saudáveis; depois da
   construção, desiste em menos de 3 minutos. A primeira subida baixa imagens e demora alguns
   minutos. O armazenamento da aplicação se prepara sozinho.

6. Confira o ambiente:

   ```bash
   pnpm env:ps
   ```

   As partes `web`, `backend`, `evolution`, `postgres` e `appdb` aparecem como `healthy`.

7. Crie o administrador, em um terminal desta máquina:

   ```bash
   pnpm admin:create
   ```

   O comando pede o nome de acesso, a senha (que não aparece na tela) e a confirmação.

8. Abra `http://localhost:8080` e entre: o nome em "Access name", a senha em "Password" e "Sign in".

## Configuração

O `.env` é ignorado pelo git. Nunca o versione.

| Item | Obrigatório | Para quê |
|---|---|---|
| `EVOLUTION_API_KEY` | sim (segredo) | chave da Evolution API, usada pelo backend |
| `WEBHOOK_SECRET` | sim (segredo) | autentica os avisos que a Evolution envia ao backend |
| `POSTGRES_PASSWORD` | sim (segredo) | senha do banco da Evolution; somente `A-Z a-z 0-9 _ -` |
| `APP_DB_PASSWORD` | sim (segredo) | senha do armazenamento da aplicação, usada pelo backend e pelo `appdb` |
| `WEB_PORT` | não (padrão `8080`) | porta da máquina, somente em `127.0.0.1`, de 1024 a 65535 |
| `AI_TOKEN_KEY` | não (sem ela o agente de IA fica indisponível) | chave de cifra dos tokens dos provedores de IA, 64 caracteres hexadecimais; só o `backend` a recebe; não é rotacionada por `env:rotate`, e trocá-la invalida os tokens salvos |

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

## Contas e administrador

Todo acesso à interface é por conta, com nome de acesso e senha. Sem login só se vê o estado das
partes. Não há cadastro público, e-mail nem senha padrão.

- **Nome de acesso**: 3 a 32 caracteres entre letras sem acento, dígitos, ponto, hífen e sublinhado;
  maiúsculas não diferenciam. Não muda depois.
- **Senha**: 12 a 128 caracteres, diferente do nome.
- **Administrador**: existe exatamente um, criado por `pnpm admin:create` na máquina do ambiente;
  repetir o comando falha sem alterar nada. Tem a própria conexão de WhatsApp, como toda conta.
- **Contas comuns**: o administrador as cria na interface, com uma senha provisória que ele entrega à
  pessoa; no primeiro acesso ela é obrigada a trocá-la. Ele também pode desativar, reativar e definir
  uma nova senha provisória. Contas não são excluídas.
- **WhatsApp por conta**: toda conta ativa, depois de definir a senha definitiva, tem a própria
  conexão: pareia, desconecta e vê os avisos somente da sua. Ninguém vê a conexão de outra conta,
  nem o administrador. Cada conexão usa uma instância própria na integração. Defina uma nova senha
  a uma conta pareada e a conexão dela é **encerrada** (a instância é removida), pois a redefinição
  pode ser a retirada do acesso de alguém: ela depende de a integração estar disponível. Veja o
  [roteiro de pareamento](docs/whatsapp-pairing.md).
- **Acesso**: vale por até 8 horas; sair, trocar ou redefinir a senha e desativar a conta encerram os
  acessos na hora.
- **Tentativas**: 5 senhas erradas seguidas em 15 minutos bloqueiam o nome por 15 minutos.

### Recuperar o administrador

Esqueceu a senha, ou o nome está bloqueado:

```bash
pnpm admin:recover
```

O comando mostra o nome de acesso do administrador somente nesse terminal, pede a senha nova e a
confirmação, encerra os acessos anteriores e remove o bloqueio, com o ambiente no ar.

Os dois comandos exigem o ambiente no ar e o armazenamento disponível. A senha nunca é passada por
argumento, variável de ambiente ou arquivo. Sem terminal (automação), leem uma linha por pedido da
entrada padrão.

## Caixa de entrada e retenção

A caixa de entrada guarda o que a conexão de cada conta recebe: texto, nome e número do contato,
conversas, mídias (imagens) e nomes de grupos. Nada é guardado antes do **aceite**, que a conta dá
no pareamento ou no cartão "Caixa de entrada". Sem aceite, a conta vê só a informação e o botão.

- **Retenção**: 30 dias por padrão, ajustável até 180 nos ajustes da conta. O que passou do prazo
  deixa de ser lido na hora e é apagado em até 1 hora.
- **Apagar tudo**: remove o histórico da conta, com confirmação.
- **Redefinir a senha**: o histórico anterior à redefinição fica **selado**: a conta não o lê mais,
  mesmo dentro do prazo. A data da redefinição aparece nos ajustes.
- **Resposta manual**: só em conversa individual. Se a integração não responder ao envio, a mensagem
  fica como não confirmada até o aviso de envio correspondente chegar.
- **Limite do apagamento**: `pnpm check:retention` prova que não há linhas vencidas nas tabelas,
  não que os dados sumiram do disco. Restos físicos, identificadores de contatos guardados na
  instância da integração e cópias no celular ou no WhatsApp não são apagados por ele. A promessa
  mostrada na tela declara esse limite.

## Agente de IA

Cada conexão tem um **agente de IA** que responde mensagens recebidas de contatos em conversa
individual, usando um token da própria conta em Anthropic ou OpenAI. Fica no cartão "AI agent"
(en) ou "Agente de IA" (es) da tela da conta: configuração, provedor e modelo, horários, pendentes
de aprovação e registro.

- **Nasce desligado**, no modo **aprovação**: cada resposta vira um rascunho na aba Pendentes e só
  é enviada quando a dona aprova (com edição opcional). O modo **automático** é escolha explícita.
- **Aceite**: ligar pela primeira vez exige aceitar o aviso versionado que descreve o envio de dados
  ao provedor. Sem aceite, sem coleta vigente da caixa de entrada e sem token válido, o agente não liga.
- **Token**: salvo por conta e por provedor, cifrado em repouso e mostrado só mascarado. Ao salvar, o
  backend faz uma chamada sem conteúdo de conversa para validá-lo; token recusado não é gravado.
  Remover o token do provedor ativo desliga o agente. Redefinir a senha por outra pessoa remove os
  tokens e desliga o agente.
- **Horários**: padrão 24 horas todos os dias, fuso UTC. Fora da janela o agente não responde nem
  guarda a mensagem para depois. Uma rajada de mensagens vira uma resposta, 10 s após a última.
  Gatilho com mais de 10 minutos é descartado.
- **Nunca responde** a grupo, a contato marcado como resposta manual, a conversa em que a dona
  respondeu depois do gatilho, nem com o agente desligado ou pausado. Estas regras são
  reavaliadas antes do provedor, antes do envio e na aprovação.
- **Dados enviados ao provedor**: somente o prompt da conta (até 4.000 caracteres) e até 20 mensagens
  de texto das últimas 24 horas da conversa, com os papéis contato e eu. Sem nomes, números, imagens
  nem ferramentas. Mídia sem legenda fica de fora.
- **Tetos**: 6 respostas ou rascunhos por conversa por hora e 30 por conexão por hora. Falha do
  provedor não envia nada, registra o motivo e não reenvia. Falha de autenticação pausa o agente; a retomada
  só é aceita com o token válido.
- **Chave `AI_TOKEN_KEY`**: 64 caracteres hexadecimais, gerados com `openssl rand -hex 32`, no `.env`.
  Só o `backend` a recebe. Não é rotacionada por `pnpm env:rotate`. Trocá-la invalida todos os
  tokens salvos, que precisam ser informados de novo. Ausente, o agente fica indisponível (`AI_KEY_MISSING`)
  e o restante da plataforma segue funcionando.
- **Limites declarados**: sem simulador de conversa; sem medição de uso nem de custo (chega na 007);
  sem RAG nem base de conhecimento; sem resposta com mídia; sem fila para fora do horário. Testes
  automatizados usam provedores simulados; nenhum token ou número real é exigido por `pnpm verify`.

## Atualizar um ambiente da feature 004

Os dados, os avisos e o pareamento são preservados: não rode `pnpm env:clean`.

1. Atualize o código e rode `pnpm install --frozen-lockfile`.
2. Rode `pnpm env:up`. Não é preciso editar o `.env`.

As instâncias da 004 continuam pareadas, mas sem imagem e sem grupo até desconectar e parear de novo
(novo pareamento). Nada do que chegou antes da atualização é recuperado:
a coleta só começa depois que a conta aceita a caixa de entrada. Voltar ao código da 004 não é
suportado.

## Atualizar um ambiente da feature 003

Os dados, os avisos e o pareamento são preservados: não rode `pnpm env:clean`.

1. Atualize o código e rode `pnpm install --frozen-lockfile`.
2. Rode `pnpm env:up`. Não é preciso editar o `.env`.

A sessão e os avisos que já existiam passam a ser do administrador, sem novo pareamento; as contas
comuns ganham a própria área de WhatsApp, vazia. Voltar ao código da 003 não é suportado.

## Atualizar um ambiente da feature 002

Os dados, os avisos e o pareamento são preservados: não rode `pnpm env:clean`.

1. Atualize o código e rode `pnpm install --frozen-lockfile`.
2. Rode `pnpm env:up`. Não é preciso editar o `.env`: o item `OPERATOR_SECRET`, se continuar lá, é
   ignorado e não dá acesso a nada (pode ser apagado).
3. Rode `pnpm admin:create` e entre com o administrador.

O ambiente fica saudável e continua contando avisos antes de haver administrador; eles passam a ser
vistos por ele. Voltar ao código da 002 não é suportado.

## Atualizar um ambiente da feature 001

Os dados e o pareamento são preservados: não rode `pnpm env:clean`.

1. Atualize o código e rode `pnpm install --frozen-lockfile`.
2. Acrescente **um item** ao `.env`: `APP_DB_PASSWORD`, com um valor novo (`openssl rand -hex 32`).
3. Rode `pnpm env:up`.
4. Rode `pnpm admin:create`: o acesso de operador deu lugar às [contas](#contas-e-administrador).

Na primeira subida, o registro de avisos anterior é importado uma única vez para o armazenamento da
aplicação; o arquivo `notices.json` fica preservado, sem alteração. O banco e o volume da integração
de WhatsApp não são tocados. Voltar ao código da 001 ainda lê os avisos anteriores à atualização; os
registrados depois não retornam ao arquivo.

## Trocar a senha do armazenamento

1. Altere `APP_DB_PASSWORD` no `.env`.
2. Rode `pnpm env:rotate`: o `appdb` é recriado, a senha nova é aplicada por dentro dele e o ambiente
   sobe. A senha antiga deixa de valer; nenhum dado nem pareamento é perdido.

Mudar o valor **sem** esse comando não altera nada: a subida falha no `backend` (senha recusada), e
restaurar o valor anterior volta a funcionar.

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
| `pnpm env:clean` | remove contêineres e volumes: **apaga todos os dados locais**, inclusive o armazenamento da aplicação (contas e avisos) e a sessão |

### Administrador

| Comando | Efeito | Precisa de |
|---|---|---|
| `pnpm admin:create` | cria o administrador; falha se já houver um | ambiente no ar |
| `pnpm admin:recover` | redefine a senha do administrador, encerra os acessos dele e remove o bloqueio | ambiente no ar |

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
| `pnpm check:retention` | confirma que nada além do permitido foi gravado, no banco da integração, no armazenamento da aplicação e no `notices.json` preservado | ambiente no ar |

### Verificações reais

Usam dados e segredos sintéticos, em projetos compose próprios que são removidos ao terminar; não
tocam o seu ambiente nem o seu `.env`.

| Comando | Prova | Precisa de |
|---|---|---|
| `pnpm test:storage` | etapas da estrutura, importação, concorrência, prazos e reconexão contra PostgreSQL real | Docker |
| `pnpm test:browser` | leiaute de 320 a 1920 pontos nos dois idiomas, teclado, toque, contraste e origem dos recursos | navegador de teste |
| `pnpm test:environment` | atualizações a partir da 001, da 002 e da 003, administrador e contas, WhatsApp por conta na integração real,  isolamento, indisponibilidade e recuperação, prazos de subida e credenciais | Docker; passa de 20 minutos |
| `pnpm verify:real` | os três anteriores, nessa ordem | Docker e navegador de teste |

`pnpm test:environment novo` roda um cenário só (`atualizacao`, `atualizacao-002`, `atualizacao-003`,
`novo`, `indisponibilidade`, `prazo`, `credencial` ou `conexoes`).

Antes de abrir um PR, nesta ordem: `pnpm run pipeline`, `pnpm check:env`, `pnpm check:secrets`,
`pnpm check:retention` e `pnpm verify:real`.

## Desenvolvimento

```bash
pnpm env:dev
```

- Mudanças em `apps/web/src`, `apps/web/index.html` e `apps/backend/src` valem sozinhas em segundos.
- Os acessos ficam no armazenamento e sobrevivem ao reinício do backend.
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
- **Armazenamento indisponível na página, ou `backend` não saudável**: veja `pnpm env:logs backend`
  (a causa aparece em uma linha `backend: storage pending (...)`) e `pnpm env:logs appdb`. Com a
  senha recusada, restaure o valor anterior de `APP_DB_PASSWORD` ou use `pnpm env:rotate`.
- **Não consigo entrar**: depois de 5 senhas erradas o nome fica bloqueado por 15 minutos; para o
  administrador, `pnpm admin:recover`. Com o armazenamento indisponível, ninguém entra.
- **Pareamento**: veja o [roteiro](docs/whatsapp-pairing.md).
