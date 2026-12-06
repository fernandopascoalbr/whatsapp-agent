# Organização da aplicação

Onde fica cada coisa na interface web e no backend, o que pode depender de quê e como acrescentar
uma tela, uma operação, uma mensagem, uma cor e um dado persistido. O desenho das partes do ambiente
está em [architecture.md](architecture.md).

As duas aplicações são organizadas por **área funcional**: um assunto, com tudo o que é só dele. As
áreas atuais são:

| Área | Assunto |
|---|---|
| `status` | estado das ligações |
| `accounts` | contas, login, acesso, gestão pelo administrador e comandos do administrador |
| `connections` | conexão de WhatsApp de cada conta: vínculo, trava, redefinição de senha e conferência de resíduo (backend) |
| `session` | sessão de WhatsApp e pareamento da conta |
| `notices` | avisos recebidos |
| `inbox` | caixa de entrada de cada conta: aceite, conversas, contatos, mídias, nomes de grupos, resposta manual e retenção (backend e web) |

Cada área tem um `index.ts`, sua única entrada pública. O que serve a mais de uma área e não é de
nenhuma fica em `shared/`. Não se cria pasta vazia nem abstração para o que ainda não existe.

## Interface web (`apps/web`)

| Caminho em `src/` | Conteúdo |
|---|---|
| `main.tsx` | inicialização: estilos, provedor de idioma e moldura |
| `app/` | a moldura (cabeçalho e conteúdo) e a composição das áreas, que as liga por propriedades |
| `features/<área>/` | componentes, regras e `api.ts` (chamadas ao backend) da área; `index.ts` |
| `shared/api/` | único ponto que fala com o backend: caminhos relativos `/api/`, prazos e códigos de falha |
| `shared/i18n/` | provedor, resolução e seletor de idioma, formatação e catálogos em `messages/` |
| `shared/theme/` | `tokens.css` (cores) e estilos de base |
| `shared/ui/` | componentes visuais comuns, no padrão shadcn/ui |
| `shared/alerts/` | alertas por origem: um visível por vez, na ordem `pair`, `action`, `access`, `session`, `renewal`, `notices`, `accounts` |
| `shared/polling/` | consulta periódica |

Fora de `src/`: `test/` (Vitest em happy-dom, sem rede) e `browser/` (Playwright, com `/api/`
simulado).

### Dependências na web

- Permitido: `main.tsx` → `app/` e `shared/`; `app/` → `index` das áreas e `shared/`; uma área →
  `shared/` e o `index` de outra área; `shared/` → `shared/`.
- Proibido, e verificado por `pnpm test`:

| Regra | Enunciado |
|---|---|
| `W1-area` | uma área importa de outra somente o `index` dela |
| `W2-shared` | `shared/` não importa `features/` nem `app/` |
| `W3-api` | somente `shared/api/` usa `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource` ou `sendBeacon` |
| `W4-app` | `features/` não importa `app/`; `app/` importa áreas somente pelo `index` |
| `W5-layout` | arquivos soltos em `src/` somente `main.tsx` e declarações `.d.ts`; nenhuma pasta vazia |

Também são verificados: todo texto vem do catálogo (`literals`, `catalog` e `pseudo`), toda cor vem
dos tokens (`colors`) e os pares de texto e fundo têm contraste de ao menos 4,5 para 1 (`contrast`).

## Backend (`apps/backend`)

| Caminho em `src/` | Conteúdo |
|---|---|
| `main.ts`, `app.ts`, `app.module.ts` | inicialização e composição: leitura da configuração, proteções gerais e módulos |
| `admin.ts` | entrada dos comandos do administrador, executados na máquina (`pnpm admin:create` e `pnpm admin:recover`); composição, como `main.ts` |
| `features/<área>/` | módulo, controladores, guardas e regras da área; `index.ts` |
| `integrations/evolution/` | **intermediário do serviço externo**: único ponto que chama a integração de WhatsApp e que usa a chave dela; `index.ts` |
| `storage/` | armazenamento da aplicação: única parte que usa `pg` e SQL; interface, prazos, etapas em `migrations/`; `index.ts`. O SQL de conteúdo da caixa de entrada (`inbox-*.ts`) fica só aqui e toda leitura dele filtra por prazo e selo |
| `shared/` | configuração, log de mensagens constantes, falhas com código estável e comparação de segredos |

Fora de `src/`: `test/` (Vitest sem Docker, com integração e armazenamento falsos) e
`test-storage/` (contra PostgreSQL real). Um intermediário de outro serviço externo, quando existir,
ganha a própria pasta em `integrations/`.

### Dependências no backend

- Permitido: composição → `index` das áreas, `storage/index` e `shared/`; uma área → `index` de outra
  área, `index` de uma integração, `storage/index` e `shared/`; `storage/` e `integrations/` →
  `shared/`.
- Proibido, e verificado por `pnpm test`:

| Regra | Enunciado |
|---|---|
| `B1-area` | uma área importa de outra somente o `index` dela |
| `B2-shared` | `shared/` não importa `features/`, `integrations/` nem `storage/` |
| `B3-storage` | somente `storage/` importa `pg`; de fora, importa-se somente `storage/index` |
| `B4-integration` | somente `integrations/` chama `fetch`; de fora, importa-se somente o `index` da integração |
| `B5-direction` | `storage/` e `integrations/` não importam `features/` |
| `B6-layout` | arquivos soltos em `src/` somente `main.ts`, `admin.ts`, `app.ts`, `app.module.ts`; nenhuma pasta vazia |

As regras estão em `infra/test/boundaries.test.mjs`; a falha nomeia o arquivo e a regra.

## Como acrescentar

Em todos os casos, o teste vem antes do código e usa somente dados sintéticos.

### Nova tela

1. Escolha a área; se o assunto for novo, crie `apps/web/src/features/<área>/` com um `index.ts`.
2. Escreva o teste em `apps/web/test/` e o componente na área, com os componentes de `shared/ui/`.
3. Chamadas ao backend ficam em `<área>/api.ts`, sobre `shared/api/`.
4. Componha a tela em `app/`, importando a área pelo `index`.
5. Siga "Nova mensagem" para cada texto, acrescente os estados dela em
   `apps/web/test/pseudo-locale.test.tsx` e em `apps/web/browser/`, e rode `pnpm verify` e
   `pnpm test:browser`.

### Nova operação do backend

1. Escolha a área em `apps/backend/src/features/` e escreva o teste em `apps/backend/test/`.
2. **Proteção de acesso**: rota usada pelo navegador fica sob `/api/` e é negada por padrão. A guarda
   global (`features/accounts/access.guard.ts`) exige o administrador com senha definitiva sem que a
   rota declare nada; as exceções são declaradas na própria rota, com `@SignedIn()` (qualquer conta
   autenticada) ou `@Public()` (sem login), e exigem decisão explícita. Acrescente a rota ao
   inventário de `apps/backend/test/authorization.test.ts`, que reprova rota não coberta. Requisição
   que altera estado já exige o cabeçalho próprio. Rota protegida confere também o cabeçalho `x-account-name` (a conta que a tela mostra) e a chamada da web o envia; uma rota nova não precisa declarar nada, mas o teste de autorização a cobre. Rota usada por outro serviço é `@Public()` para a
   guarda e autentica antes de interpretar o corpo.
3. **Validação de entrada**: leia somente os campos necessários, confira tipo, formato e tamanho e
   recuse o restante. Texto recebido não é repassado nem gravado sem conjunto fechado.
4. **Códigos estáveis**: recusas e falhas saem como `ApiException` com um código constante
   (`{"error":{"code":...}}`); nunca a mensagem de uma exceção. A interface traduz o código novo em
   `shared/alerts/` e nos catálogos.
5. **Log sem dados**: registre somente mensagens constantes de `shared/log.ts`; nada da requisição,
   da resposta, do banco ou de um serviço externo.
6. Serviço externo é chamado só pelo intermediário em `integrations/`; dado persistido, só por
   `storage/` (veja "Novo dado persistido"). Registre o módulo da área em `app.module.ts`.

### Nova mensagem

1. Acrescente a chave em `apps/web/src/shared/i18n/messages/en.ts` e em `es.ts` (o tipo exige as
   duas), com os mesmos parâmetros `{nome}`.
2. Use os termos do [glossário](glossary.md); conceito novo entra nele primeiro.
3. No componente, use `t('chave')`. Estado do componente guarda a chave, nunca o texto traduzido;
   datas e números usam `formatDate` e `formatNumber`.
4. `pnpm test` reprova chave ausente ou vazia, texto fora do catálogo e mensagem que não aparece em
   nenhuma tela percorrida.

### Nova cor

1. Procure um papel existente em `apps/web/src/shared/theme/tokens.css`; para um novo, declare
   `--color-<papel>` em hexadecimal somente ali.
2. Texto sobre fundo é um par (`<papel>` e `<papel>-foreground`) com contraste de ao menos 4,5 para
   1; cor que não é texto é declarada como tal em `apps/web/test/contrast.test.ts`.
3. Use as classes do token (`bg-<papel>`, `text-<papel>-foreground`). Hexadecimal, função de cor ou
   cor da paleta padrão fora de `tokens.css` reprova `pnpm test`.

### Novo dado persistido

1. Confira se o dado precisa mesmo ser guardado e declare-o no data-model da feature: conteúdo
   pessoal exige decisão explícita.
2. **Etapa de evolução**: acrescente um arquivo no fim de `apps/backend/src/storage/migrations/` e
   em `migrations/index.ts`, com a versão seguinte. Etapa publicada não muda; cada uma roda em uma
   transação, uma única vez. Prove-a em `apps/backend/test-storage/` (`pnpm test:storage`).
3. O acesso fica em `storage/`, com a operação na interface `Storage` (e no substituto
   `apps/backend/test/fake-storage.ts`), dentro do prazo único de operação.
4. **Conferência de retenção**: declare a etapa, as relações, as colunas, os tipos e os valores
   admitidos em `infra/scripts/check-retention.mjs`; o que não for declarado reprova
   `pnpm check:retention`. Atualize a retenção em [architecture.md](architecture.md).
5. Quem expõe o dado é uma operação de uma área, com **proteção de acesso**, **validação de entrada**,
   **códigos estáveis** de falha (sem armazenamento: `503 STORAGE_UNAVAILABLE`) e **log sem dados**,
   como em "Nova operação do backend".
