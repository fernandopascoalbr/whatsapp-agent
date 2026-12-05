# Desenho macro

Monorepo pnpm com duas aplicações (`apps/web`, React; `apps/backend`, NestJS) e uma pasta de
infraestrutura (`infra`). O ambiente é um docker-compose com quatro partes. O backend é o único que
opera a integração de WhatsApp (Evolution API) e recebe dela avisos autenticados, dos quais guarda
apenas tipo, horário e quantidade.

Configuração e comandos estão no [README](../README.md). O pareamento de um número está no
[roteiro](./whatsapp-pairing.md): mensagens reais passam por este ambiente.

## Onde fica cada coisa

| Caminho | Conteúdo |
|---|---|
| `apps/web` | interface web e configuração do nginx |
| `apps/backend` | API do backend |
| `infra/evolution` | imagem derivada da Evolution: filtro de log e verificação de saúde |
| `infra/scripts` | comandos `env:*` e `check:*` |
| `infra/test` | testes da infraestrutura |
| `compose.yaml`, `compose.dev.yaml` | ambiente construído e acréscimos do modo de desenvolvimento |
| `specs` | especificações e planos das histórias |

## Partes

| Parte | Imagem | Responsabilidade | Porta interna | Redes | Volumes |
|---|---|---|---|---|---|
| `web` | construída: `node:24.23.0-alpine3.24` para o build, `nginx:1.30.8-alpine` na execução | entrega a interface e repassa `/api/` | 8080 | `edge` | nenhum |
| `backend` | construída: `node:24.23.0-alpine3.24` | estado, acesso de operador, sessão de WhatsApp, avisos | 3000 | `edge`, `integration` | `backend_data` em `/data` |
| `evolution` | derivada de `evoapicloud/evolution-api:v2.3.8`, fixada por digest | integração de WhatsApp | 8080 | `integration`, `data` | `evolution_instances` em `/evolution/instances` |
| `postgres` | `postgres:17.12-alpine3.24` | persistência da Evolution | 5432 | `data` (interna, sem saída externa) | `postgres_data` |
| `appdb` | derivada de `postgres:17.12-alpine3.24` | armazenamento da aplicação | 5432 | `storage` (interna, sem saída externa) | `appdb_data` |

O nome do projeto compose é `whatsapp-agent`. Todas as partes usam `restart: unless-stopped`.

## Comunicações permitidas

| Quem inicia → destino | Finalidade | Protocolo | Autenticação |
|---|---|---|---|
| navegador → `web` | obter a interface e chamar `/api/` | HTTP em loopback | nenhuma para a interface |
| `web` → `backend` | repasse de `/api/` | HTTP, rede `edge` | a do navegador: cookie de operador nas rotas protegidas; `/api/health` e a entrada do operador são públicos |
| `backend` → `evolution` | estado, pareamento e desconexão | HTTP, rede `integration` | cabeçalho `apikey` |
| `evolution` → `backend` | avisos | HTTP POST, rede `integration` | cabeçalho `x-webhook-secret` |
| `evolution` → `postgres` | persistência | protocolo do PostgreSQL, rede `data` | usuário e senha |
| `evolution` → WhatsApp (externo) | manter a sessão e receber avisos | TLS/WebSocket | credenciais da sessão |
| `evolution` → `web.whatsapp.com` e GitHub (externo) | descobrir a versão do protocolo, sem dados de mensagem | HTTPS | nenhuma |

A única comunicação externa que envolve mensagens é a ligação entre a `evolution` e o WhatsApp.

## Comunicações proibidas

- Navegador ou `web` para `evolution` ou `postgres`: não há rede em comum.
- `backend` para `postgres`: não há rede em comum.
- Máquina hospedeira para `backend`, `evolution` ou `postgres`: nenhuma porta publicada.
- Máquina hospedeira ou navegador para a rota de avisos (`/webhooks/evolution`): `web` repassa somente
  `/api/`, nos dois modos.
- Qualquer parte para telemetria, relatório de erros, IA ou outro serviço externo.

O backend não habilita CORS: o navegador fala sempre com a mesma origem da interface.

## Portas publicadas

| Na máquina | No contêiner | Motivo |
|---|---|---|
| `127.0.0.1:${WEB_PORT:-8080}` | `web:8080` | o navegador do desenvolvedor abre a interface e chega ao backend por `/api/` |

Nenhuma outra. `pnpm check:env` reprova qualquer porta, rede, volume ou imagem fora deste desenho.

## Saúde e disponibilidade

Uma parte está **saudável** quando `pnpm env:ps` a mostra como `healthy`. As verificações rodam a cada
5 s, com limite de 5 s e 5 tentativas:

| Parte | Verificação | Tolerância inicial |
|---|---|---|
| `postgres` | `pg_isready` no próprio contêiner | 30 s |
| `evolution` | consulta autenticada das instâncias, que exige a API e o banco | 120 s |
| `backend` | `GET /health/live` | 30 s |
| `web` | `GET /` | 30 s |

**Ambiente saudável** são as quatro partes `healthy`.

**Disponibilidade** é o que a página mostra, a partir de `/api/health`: o backend está disponível se
responde em até 5 s; a integração aparece como disponível, não autenticada (chave recusada) ou
indisponível. Ter um número pareado não faz parte da saúde nem da disponibilidade.

## Ordem de construção e inicialização

1. Build das imagens `web`, `backend` e `evolution`. Qualquer falha interrompe a subida.
2. `postgres` até ficar saudável.
3. `evolution`, que aplica as migrações ao arrancar, depois do `postgres`. O `backend` sobe em
   paralelo, sem depender da `evolution`.
4. `web`, depois do `backend` saudável.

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
| `backend_data` | `notices.json`: tipo, horário e quantidade de avisos |
| memória do `backend` | acessos de operador, por no máximo 8 horas |

Mensagens, mídias, contatos, conversas, etiquetas e histórico não são gravados no banco
(`pnpm check:retention`). `pnpm env:clean` apaga os volumes.

## Logs

A Evolution imprime conteúdo de mensagens em log sem opção para desligar. Por isso a imagem derivada
passa **toda** a saída dela por um filtro de falha fechada (`infra/evolution/log-guard.mjs`): nenhum
texto original é repassado, somente linhas fixas `evolution-guard:` e contadores.

**Custo**: os logs da `evolution` servem pouco para depuração, e não há modo de log bruto. Atualizar a
versão da Evolution exige conferir de novo o filtro e a retenção.

Nas demais partes: o `postgres` não registra instruções, parâmetros nem mensagens que possam citar
valores; o nginx não registra acessos; o backend escreve somente mensagens constantes.

## Reservado a histórias futuras

Está fixado apenas o necessário: a divisão em `apps/web` e `apps/backend`, as comunicações acima e as
ferramentas de build, teste e estilo. O código em `src/` fica sem convenção de camadas ou pastas.

Não estão decididos: bibliotecas de interface, estilo, estado, rotas e acesso a dados na web; módulos,
camadas, ORM, banco do backend, validação, logger e padrões internos do backend; autenticação de
usuários; integração contínua remota.
