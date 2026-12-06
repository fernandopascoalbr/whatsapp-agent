# Desenho macro

Monorepo pnpm com duas aplicações (`apps/web`, React; `apps/backend`, NestJS) e uma pasta de
infraestrutura (`infra`). O ambiente é um docker-compose com cinco partes. O backend é o único que
opera a integração de WhatsApp (Evolution API) e recebe dela avisos autenticados, dos quais guarda
apenas tipo, horário e quantidade. Em um armazenamento próprio da aplicação, separado do banco da
integração, ficam esses avisos e as contas de quem usa a interface. Onde fica cada coisa dentro das aplicações está em [organização](./organization.md).

Configuração e comandos estão no [README](../README.md). O pareamento de um número está no
[roteiro](./whatsapp-pairing.md): mensagens reais passam por este ambiente.

## Onde fica cada coisa

| Caminho | Conteúdo |
|---|---|
| `apps/web` | interface web e configuração do nginx |
| `apps/backend` | API do backend |
| `infra/evolution` | imagem derivada da Evolution: filtro de log e verificação de saúde |
| `infra/appdb` | imagem do armazenamento da aplicação: provisionamento, verificação e troca de senha |
| `infra/scripts` | comandos `env:*`, `admin:*` e `check:*` |
| `infra/verify` | verificações reais: `test:storage` e `test:environment` |
| `infra/test` | testes da infraestrutura |
| `compose.yaml`, `compose.dev.yaml` | ambiente construído e acréscimos do modo de desenvolvimento |
| `specs` | especificações e planos das histórias |

## Partes

| Parte | Imagem | Responsabilidade | Porta interna | Redes | Volumes |
|---|---|---|---|---|---|
| `web` | construída: `node:24.23.0-alpine3.24` para o build, `nginx:1.30.8-alpine` na execução | entrega a interface e repassa `/api/` | 8080 | `edge` | nenhum |
| `backend` | construída: `node:24.23.0-alpine3.24` | estado, contas e login, conexão de WhatsApp de cada conta, avisos; prepara e usa o armazenamento | 3000 | `edge`, `integration`, `storage` | `backend_data` em `/data` (somente leitura) |
| `evolution` | derivada de `evoapicloud/evolution-api:v2.3.8`, fixada por digest | integração de WhatsApp | 8080 | `integration`, `data` | `evolution_instances` em `/evolution/instances` |
| `postgres` | `postgres:17.12-alpine3.24` | persistência da Evolution | 5432 | `data` (interna, sem saída externa) | `postgres_data` |
| `appdb` | derivada de `postgres:17.12-alpine3.24` | armazenamento da aplicação; cria o usuário e o banco do backend | 5432 | `storage` (interna, sem saída externa) | `appdb_data` em `/var/lib/postgresql/data` |

O nome do projeto compose é `whatsapp-agent`. Todas as partes usam `restart: unless-stopped`.

## Comunicações permitidas

| Quem inicia → destino | Finalidade | Protocolo | Autenticação |
|---|---|---|---|
| navegador → `web` | obter a interface e chamar `/api/` | HTTP em loopback | nenhuma para a interface |
| `web` → `backend` | repasse de `/api/`: login, conta, gestão de contas, WhatsApp e caixa de entrada (ler, aceitar, ajustar a retenção, responder, buscar imagem) | HTTP, rede `edge` | a do navegador: cookie `account_session` e cabeçalho `x-account-name` (a conta que a tela mostra) nas rotas protegidas; públicos: `GET /api/health` e `POST /api/session` |
| `backend` → `evolution` | por instância (`operator` ou `wa-` e 32 hexadecimais): estado, criação, renovação do QR code, sair e remover; listar as instâncias para a conferência de resíduo; **enviar texto a um contato** (resposta manual: o conteúdo sai para o WhatsApp) e obter o nome de um grupo (`findGroupInfos`, 3 s, falha ignorada) | HTTP, rede `integration`, com prazo por operação | cabeçalho `apikey` |
| `backend` → provedor de IA (`api.anthropic.com` ou `api.openai.com`, escolhido pela conta) | validar o token (lista de modelos, sem conteúdo); com o agente ligado, enviar prompt e até 20 mensagens de texto da conversa (sem nomes, números ou mídia) | HTTPS, rede `edge`, prazo de 30 s, sem repetição, sem redirecionamento | token da conta no cabeçalho da chamada |
| `evolution` → `backend` | avisos **com conteúdo** (texto, nome e número do contato; em instâncias novas, imagem em base64, até 24 MB), com o nome da instância, contados somente se há vínculo vigente com esse nome; sem aceite da conta, nada é guardado | HTTP POST, rede `integration` | cabeçalho `x-webhook-secret` |
| pessoa na máquina → Docker (`pnpm admin:create` e `pnpm admin:recover`: `docker compose exec backend node dist/admin.js`) | criar o administrador e redefinir a senha dele | API local do Docker; entrada e saída pelo terminal | acesso ao Docker da máquina (quem o tem já controla os dados) |
| processo do comando (dentro do `backend`) → `appdb` | ler e gravar a conta do administrador, os acessos e as tentativas | protocolo do PostgreSQL, rede `storage` | a mesma do backend, vinda do ambiente do contêiner |
| `evolution` → `postgres` | persistência | protocolo do PostgreSQL, rede `data` | usuário e senha |
| `backend` → `appdb` | preparar a estrutura, importar o registro antigo, gravar e consultar avisos, contas, acessos e tentativas; na caixa de entrada, mensagens, contatos, conversas, imagens (`image_file`) e configuração de retenção; conferir disponibilidade | protocolo do PostgreSQL (TCP 5432), rede `storage` interna, sem TLS | usuário `app_backend` e senha `APP_DB_PASSWORD` (SCRAM-SHA-256) |
| `evolution` → WhatsApp (externo) | manter a sessão e receber avisos | TLS/WebSocket | credenciais da sessão |
| `evolution` → `web.whatsapp.com` e GitHub (externo) | descobrir a versão do protocolo, sem dados de mensagem | HTTPS | nenhuma |

As comunicações externas que envolvem mensagens são a ligação entre a `evolution` e o WhatsApp e, só com o
agente da conta ligado, a chamada do `backend` ao provedor de IA escolhido pela conta (ver "Agente de IA").

## Comunicações proibidas

- Navegador ou `web` para `evolution`, `postgres` ou `appdb`: não há rede em comum.
- `backend` para `postgres` (banco da integração): não há rede em comum.
- `evolution` para `appdb`: não há rede em comum.
- Máquina hospedeira para `backend`, `evolution`, `postgres` ou `appdb`: nenhuma porta publicada.
- Máquina hospedeira ou navegador para a rota de avisos (`/webhooks/evolution`): `web` repassa somente
  `/api/`, nos dois modos.
- Qualquer parte para telemetria, relatório de erros ou outro serviço externo.
- Qualquer parte, exceto o `backend`, para provedor de IA.

O comando do administrador não chama o backend em execução nem abre porta, e não existe rota HTTP
para criar ou recuperar o administrador.

O backend não habilita CORS: o navegador fala sempre com a mesma origem da interface.

## Quem chama o quê

| Rota do backend | Quem |
|---|---|
| `GET /api/health`, `POST /api/session` | qualquer um, sem login |
| `GET /health/ready` | sem login, somente a verificação de saúde, dentro da rede |
| `POST /webhooks/evolution` | somente a `evolution`, com o segredo do aviso |
| `GET` e `DELETE /api/session`, `PUT /api/session/password` | qualquer conta autenticada, inclusive com senha provisória |
| `/api/whatsapp/session`, `/api/whatsapp/session/pairing`, `/api/whatsapp/notices` | toda conta ativa com senha definitiva, somente sobre a própria conexão; nenhuma rota recebe conta ou conexão |
| `/api/accounts` e o que houver abaixo dela | somente o administrador, com senha definitiva |

O backend nega por padrão: rota sem declaração exige o administrador. Toda rota protegida, exceto
`GET /api/session`, exige `x-account-name` igual ao nome da conta do acesso; senão responde
`409 ACCOUNT_CHANGED`, sem ler nem alterar nada (a tela de outra aba não age em nome da conta errada).

## Conexões de WhatsApp por conta

Cada conta tem no máximo uma **conexão**, com o **vínculo** vigente: o nome da instância na integração
(`wa-` e 32 hexadecimais aleatórios, ou `operator`, a sessão preservada de antes da 004, que nunca é
criada de novo). Pareamento cria um vínculo novo, em instância nova; desconectar ou redefinir a senha
da conta o encerra e remove a instância. Os avisos são atribuídos pelo nome da instância ao vínculo
vigente: aviso de nome sem vínculo vigente é recusado (`404`) e nada é guardado. `operator` fica com
o administrador (criado depois, se preciso).

- **Trava e prazos**: uma operação por conta de cada vez, no processo do backend; cada chamada à
  integração tem prazo próprio (3 a 20 s) e o `nginx` espera até 130 s pela soma de uma operação.
- **Redefinição de senha**: o vínculo da conta é encerrado antes de a senha ser gravada, a pedido de
  um acesso do administrador ainda válido; sem a integração, a senha não muda (`503`).
- **Resíduo**: instância `wa-` sem vínculo vigente (pedido abandonado, falha no meio, criada por
  fora) é removida pelo backend em até 90 s, por uma conferência periódica. `operator` nunca é
  removido por ela. Risco residual: uma instância removida da integração pode ainda existir no
  celular como dispositivo vinculado até a pessoa removê-lo pelo aparelho.
- **Retenção por conexão**: o armazenamento guarda o identificador da conexão, a conta, o nome da
  instância e a situação do vínculo, mais os avisos por conexão (tipo, horário, quantidade). Nenhum
  número, nome de perfil nem QR code.

## Isolamento dos armazenamentos

Os dados da aplicação e os da integração ficam em **duas instâncias PostgreSQL**, cada uma com volume
próprio. O isolamento vale nos dois sentidos, em ambiente novo ou atualizado da feature 001:

1. **Credenciais**: cada usuário só existe na própria instância. A senha da integração não autentica
   no `appdb`, e `app_backend` não autentica no `postgres`.
2. **Rede**: `evolution` não tem rede em comum com `appdb`; `backend` não tem rede em comum com
   `postgres`.
3. **Configuração**: `POSTGRES_PASSWORD` só chega a `postgres` e `evolution`; `APP_DB_PASSWORD`, só a
   `appdb` e `backend`.

**Não há credencial administrativa na configuração.** O superusuário do `appdb` (`appdb_admin`) nasce
com uma senha aleatória descartável, anulada em seguida: só é utilizável pelo soquete local, dentro do
contêiner. Onde esse uso administrativo acontece:

| O quê | Quem | Quando |
|---|---|---|
| criar o usuário `app_backend` (sem poderes administrativos) e o banco `app` | `infra/appdb/provision.sh`, dentro do `appdb` | a cada início do `appdb`, repetindo até conseguir; nunca altera senha existente |
| trocar a senha do backend | `infra/appdb/rotate.sh`, dentro do `appdb` | somente por `pnpm env:rotate` |
| conferir a retenção | `pnpm check:retention`, por `docker compose exec appdb psql` | sob demanda |

A estrutura do banco `app` não precisa desses poderes: o backend é dono dele e aplica sozinho, na
subida, as etapas versionadas de `apps/backend/src/storage/migrations/`, cada uma uma única vez e em
transação própria. Um armazenamento em versão mais nova que a do código não é tocado. Na primeira
preparação, o registro de avisos anterior (`notices.json`) é importado uma única vez; o arquivo não é
alterado.

## Portas publicadas

| Na máquina | No contêiner | Motivo |
|---|---|---|
| `127.0.0.1:${WEB_PORT:-8080}` | `web:8080` | o navegador do desenvolvedor abre a interface e chega ao backend por `/api/` |

Nenhuma outra. `pnpm check:env` reprova qualquer porta, rede, volume ou imagem fora deste desenho.

## Saúde e disponibilidade

Uma parte está **saudável** quando `pnpm env:ps` a mostra como `healthy`:

| Parte | Verificação | Intervalo, limite, tentativas | Tolerância inicial |
|---|---|---|---|
| `postgres` | `pg_isready` no próprio contêiner | 5 s, 5 s, 5 | 30 s |
| `appdb` | o servidor aceita TCP e o usuário e o banco do backend existem | 2 s, 2 s, 3 | 165 s |
| `evolution` | consulta autenticada das instâncias, que exige a API e o banco | 5 s, 5 s, 5 | 120 s |
| `backend` | `GET /health/ready`: o armazenamento foi preparado desde o início do processo | 2 s, 2 s, 3 | 165 s |
| `web` | `GET /` | 5 s, 5 s, 5 | 30 s |

**Ambiente saudável** são as cinco partes `healthy`.

Com o armazenamento fora depois de preparado, o backend continua saudável e respondendo o estado,
mas sem armazenamento não há como autorizar: login, acesso em uso, sessão, pareamento, avisos
(consulta e recebimento) e gestão de contas respondem `503` em até 4 s, nada é guardado para gravar
depois e os comandos `admin:*` falham sem efeito. Voltando o armazenamento, a recuperação é
automática em até 30 s, e os acessos que não venceram continuam valendo. Um backend que reinicia sem
armazenamento responde do mesmo modo, mas só fica saudável depois de prepará-lo.

A saúde não depende de haver administrador: um ambiente sem ele fica saudável e continua contando
avisos.

**Disponibilidade** é o que a página mostra, a partir de `/api/health`: o backend está disponível se
responde em até 5 s; a integração aparece como disponível, não autenticada (chave recusada) ou
indisponível; o armazenamento, como disponível ou indisponível; sem resposta do backend, as duas
últimas aparecem como desconhecidas. A mesma consulta diz se há administrador (`present`, `missing`
ou, sem armazenamento, `unknown`); a página avisa quando falta criá-lo. Ter um número pareado não faz parte da saúde nem da
disponibilidade.

## Ordem de construção e inicialização

1. Build das imagens `web`, `backend`, `evolution` e `appdb`. Qualquer falha interrompe a subida.
2. `postgres` até ficar saudável; depois `evolution`, que aplica as próprias migrações.
3. `appdb` e `backend` sobem sem esperar um pelo outro: o `backend` escuta e prepara o armazenamento
   em segundo plano, tentando a cada 2 s.
4. `web`, depois do `backend` iniciado: a interface abre mesmo sem armazenamento.

Depois da construção, `pnpm env:up` espera as partes por no máximo 175 s: um armazenamento que fica
pronto até cerca de 160 s ainda leva ao sucesso, e um que nunca fica (inacessível, senha recusada,
etapa com falha, versão mais nova ou registro antigo ilegível) reprova a subida em menos de 3
minutos, sem apagar dados.

O backend não guarda o estado da integração: consulta a `evolution` a cada pedido, o que cobre queda e
retorno. O nginx resolve o endereço do backend a cada poucos segundos e sobrevive à recriação dele.

## Modos

| | Execução construída (`pnpm env:up`) | Desenvolvimento (`pnpm env:dev`) |
|---|---|---|
| Arquivos | `compose.yaml` | `compose.yaml` e `compose.dev.yaml` |
| `web` | arquivos estáticos no nginx | Vite com recarga automática, com o mesmo repasse de `/api/` |
| `backend` | `node dist/main.js`, só dependências de produção | compilação e reinício automáticos |
| Mudança de código | só vale depois de novo `pnpm env:up` | sincronizada e aplicada sozinha |
| Mudança de manifesto ou lockfile | novo `pnpm env:up` | a imagem é reconstruída automaticamente |
| Mudança em `infra`, no compose ou no `.env` | novo `pnpm env:up` | reiniciar o `pnpm env:dev` |
| Terminal | retorna quando o ambiente está saudável | fica anexado |

Portas, redes, volumes, autenticação e filtro de log são os mesmos nos dois modos. Os Dockerfiles têm
contexto na raiz do repositório e não recebem segredos no build.

## Retenção

| Onde | O quê |
|---|---|
| `postgres_data` | nome e token da instância; número, identificador, nome de perfil e URL da foto do próprio número pareado; estado e motivo de desconexão; credenciais da sessão; opções e o endereço e segredo do aviso |
| `evolution_instances` | chaves do protocolo, cujos nomes e conteúdo **incluem identificadores (números) de contatos**; indispensáveis à sessão, não cifrados, somente nesta máquina |
| `appdb_data` | o registro de avisos por conexão (tipo do conjunto fechado, horário e quantidade); na caixa de entrada, mensagens (texto, nome e número), contatos, conversas, imagens em `image_file` e a retenção, até o prazo e o selo (ver abaixo); a conexão de cada conta (identificador, conta, nome da instância e situação do vínculo); contas (nome de acesso, senha somente como `scrypt` com sal, papel, estado, criação); acessos em vigor (somente o hash do token, até 8 horas); controle de tentativas (chave não legível derivada do nome, instantes, até 15 minutos); versões da estrutura |
| `backend_data` | o `notices.json` anterior à atualização, preservado e somente para leitura (vazio em ambiente novo) |

Acesso encerrado é apagado na hora. O backend apaga a cada 60 s os acessos expirados e os controles
de tentativas sem efeito: em até 24 horas, e em até 5 minutos depois de uma parada ou da volta do
armazenamento. Nada de autenticação fica na memória do backend.

### Caixa de entrada: retenção, selagem e apagamento (FR-012, FR-013, FR-022, FR-023)

- **Coleta**: só para conexões com aceite vigente (`collect_from`, `accepted_*`). A transação de coleta
  grava a mensagem, o contato, a conversa e a imagem, e só então o webhook responde `200`. Repetição
  do aviso não conta de novo.
- **Retenção**: 30 dias por padrão; a conta ajusta de 1 a 180 dias. A leitura filtra por prazo e por
  selo (`seal`): o que passou do prazo ou é anterior à selagem é ilegível na hora, sem esperar o
  descarte.
- **Selagem**: redefinir a senha de uma conta incrementa o `seal` na mesma transação que grava a senha
  (`replacePassword` recebe `sealAt`). Falhou, nada selou. A resposta é igual com e sem conteúdo;
  nenhuma contagem sai. `admin:recover` e a troca da própria senha não selam.
- **Apagar tudo** (`DELETE history`) e **mudar a retenção** (`PUT retention`) exigem confirmação no
  corpo e valem a partir do `COMMIT`.
- **Descarte**: a cada 60 s o backend apaga o que venceu, o que foi selado e as chaves de envio com
  mais de 24 horas (anuladas, não a linha). Sem armazenamento, a leitura responde `503` e o descarte
  tenta de novo.
- **Sem backup nem exportação**. A plataforma não compacta nem reescreve o armazenamento: o espaço é
  reaproveitado pela limpeza automática do banco.

### O que `pnpm check:retention` NÃO prova

`pnpm check:retention` comprova, no armazenamento da aplicação, que não há linha vencida nem
conteúdo fora do declarado (reprova qualquer dado além disso; linha vencida há mais de 1 hora é falha).
Não comprova:

- **Resíduo físico** (FR-022): páginas ainda não reaproveitadas e o registro de transações do banco
  podem guardar o conteúdo apagado até a limpeza automática ou até `pnpm env:clean`.
- **`evolution_instances`**: chaves do protocolo, com identificadores (números) de contatos, seguem a
  vida da conexão. Só saem com `pnpm env:clean` ou ao remover a instância (redefinir a senha de uma
  conta pareada remove a instância).
- **Celular e WhatsApp**: o que está no aparelho pareado ou no WhatsApp da pessoa não é apagado pela
  plataforma.

A promessa de retenção mostrada na tela declara esse limite. Revisão jurídica e de base legal estão em
[validação final](validacao-final.md).

`pnpm env:down` preserva os volumes; `pnpm env:clean` os apaga.

## Agente de IA

Origem da resposta: `agent` quando enviada sem edição (automática ou aprovada sem alterar); `platform`
quando a dona editou o texto ao aprovar. Nas duas, a mensagem é da dona e não dispara novo gatilho.

- **Quem chama o provedor**: só o `backend`, com o token da conta descifrado em memória durante a
  chamada. A chave `AI_TOKEN_KEY` (AES-256-GCM, dado autenticado `conta|provedor`) fica no ambiente do
  `backend`, nunca no banco nem em volume. Trocá-la invalida os tokens salvos.
- **Dados enviados**: prompt da conta e até 20 mensagens de texto das últimas 24 horas da conversa
  individual do gatilho, com os papéis contato e eu. Nenhum nome, número, mídia ou ferramenta.
- **Três checagens separadas** antes de qualquer efeito: início da chamada (`beginCall`), resposta
  recebida (`finishCall`) e despacho (`beginDispatch`). Cada uma reavalia as regras de nunca responder e
  compara o contador `rule_version`, para detectar mudança durante a chamada de até 30 s. Nenhuma trava
  fica segurada durante a chamada ao provedor. `dispatching` é o ponto sem volta.
- **Agendamento**: tabela `agent_run` em espera, com executor de 2 s, sem fila externa. Reinício descarta
  gatilho com mais de 10 minutos e marca execução interrompida como falha.
- **Armazenamento**: rascunhos, registros e a marca de resposta manual seguem a retenção, a selagem e o
  "apagar tudo" da caixa de entrada.

## Logs

A Evolution imprime conteúdo de mensagens em log sem opção para desligar. Por isso a imagem derivada
passa **toda** a saída dela por um filtro de falha fechada (`infra/evolution/log-guard.mjs`): nenhum
texto original é repassado, somente linhas fixas `evolution-guard:` e contadores.

**Custo**: os logs da `evolution` servem pouco para depuração, e não há modo de log bruto. Atualizar a
versão da Evolution exige conferir de novo o filtro e a retenção.

Nas demais partes: o `postgres` e o `appdb` não registram instruções, parâmetros nem mensagens que
possam citar valores; o nginx não registra acessos; o backend escreve somente mensagens constantes,
inclusive sobre o armazenamento (preparado, ou pendente e por qual causa, registrada quando muda); os
scripts do `appdb` escrevem somente mensagens constantes.

## Reservado a histórias futuras

Estão decididas a organização por área funcional, as dependências permitidas, os idiomas, o tema, os
componentes visuais, o acesso ao armazenamento ([organização](./organization.md)) e a autenticação por
conta.

Não estão decididos: navegação entre páginas e gerência de estado na web; ORM ou outra camada de acesso a dados, caso o modelo cresça;
validação e logger no backend; integração contínua remota; produção.
