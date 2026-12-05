# Contrato: interface web

## Organização

```text
src/
├── main.tsx
├── app/                    # App (moldura) e composição das áreas
├── features/
│   ├── status/             # estado das ligações
│   ├── operator/           # acesso de operador
│   ├── session/            # sessão de WhatsApp e pareamento
│   └── notices/            # avisos
│       (cada área: index.ts, componentes, api.ts da área)
└── shared/
    ├── api/                # único ponto que fala com o backend
    ├── i18n/               # provider, resolução, formatação, seletor, messages/en.ts e es.ts
    ├── theme/              # tokens.css e estilos de base
    ├── ui/                 # componentes shadcn/ui
    ├── alerts/             # alertas por origem
    └── polling/            # consulta periódica
```

| Regra | Enunciado |
|---|---|
| `W1-area` | `features/a` importa de `features/b` somente `features/b/index` |
| `W2-shared` | `shared/` não importa `features/` nem `app/` |
| `W3-api` | somente `shared/api/` usa `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource` ou `sendBeacon` |
| `W4-app` | `features/` não importa `app/`; `app/` importa áreas somente pelo `index` |
| `W5-layout` | arquivos soltos em `src/` somente `main.tsx` e declarações `.d.ts`; nenhuma pasta vazia |

O comportamento de alertas da 001 permanece: um único alerta visível, pela ordem
`pair`, `action`, `session`, `renewal`, `notices`; a composição em `app/` liga as áreas por
propriedades, sem uma importar partes internas da outra.

## Idiomas

- Somente `en` e `es`. Resolução e persistência no [data-model](../data-model.md).
- `<html lang>` e `document.title` acompanham o idioma ativo.
- Seletor sempre visível na moldura: grupo com nome do catálogo, dois botões, "English" e "Español"
  (cada um com o próprio atributo `lang`), `aria-pressed` no ativo. Um clique troca.
- Fora do catálogo somente: o nome do produto "WhatsApp Agent", os nomes dos idiomas no seletor e
  dados (números, datas).
- Datas: `Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'medium' })`; quantidades:
  `Intl.NumberFormat(locale)`; fuso do navegador.
- Tipos de aviso traduzidos; desconhecido vira "unknown"/"desconocido".
- Estado do componente guarda chaves de mensagem, nunca texto traduzido.

### Textos de referência (o glossário em `docs/glossary.md` manda)

| Conceito | en | es |
|---|---|---|
| backend | Backend | Backend |
| integração de WhatsApp | WhatsApp integration | Integración de WhatsApp |
| armazenamento | Storage | Almacenamiento |
| operador | Operator | Operador |
| segredo de operador | Operator secret | Secreto de operador |
| sessão | Session | Sesión |
| pareamento / parear | Pairing / Pair | Emparejamiento / Emparejar |
| QR code | QR code | Código QR |
| aviso | Notification | Notificación |
| disponível / indisponível | available / unavailable | disponible / no disponible |
| não autenticada | not authenticated | no autenticada |
| desconhecido | unknown | desconocido |
| verificando | checking | comprobando |
| conectado / conectando / não conectado | connected / connecting / not connected | conectado / conectando / no conectado |

## Verificações de texto

- `catalog`: toda chave presente e não vazia nos dois idiomas, com os mesmos parâmetros; a falha nomeia
  idioma e chave.
- `literals`: análise sintática de `src/**/*.{ts,tsx}` (exceto `shared/i18n/messages/`) reprova, com
  arquivo e linha, texto com letras em: conteúdo JSX; atributos `alt`, `title`, `placeholder`, `label`,
  `aria-label`, `aria-description`, `aria-valuetext`; literais em expressões JSX filhas; atribuição a
  `document.title`.
- `pseudo`: renderiza todas as telas e estados com um catálogo de marcadores; todo texto visível ou
  anunciado deve ser marcador, dado ou exceção declarada.

## Tokens

Definição única: `shared/theme/tokens.css`, bloco `@theme` com `--color-*: initial` e hexadecimais.
Papéis: `background`, `foreground`, `card`, `card-foreground`, `muted`, `muted-foreground`, `primary`,
`primary-foreground`, `secondary`, `secondary-foreground`, `destructive`, `destructive-foreground`,
`success`, `success-foreground`, `warning`, `warning-foreground`, `border`, `input`, `ring`.

- Texto e fundo: todo par `X`/`X-foreground`, mais `foreground`/`background`,
  `muted-foreground`/`background` e `muted-foreground`/`card`: contraste mínimo 4,5 para 1. Todo token
  não textual (`border`, `input`, `ring`) é declarado como tal no teste.
- Verificação `colors`: reprova, com arquivo e linha, fora de `tokens.css`: hexadecimal, funções de
  cor, cores nomeadas em CSS, em `style` ou em valores arbitrários, e classes da paleta padrão
  (`text-white`, `bg-red-500` etc.), em `src/` e `index.html`. `transparent`, `current` e `inherit` são
  permitidos.
- Exceção única: `features/session/QrCode.tsx` contém uma ocorrência de `#ffffff` como fundo fixo da
  área do QR, comentada como exceção; o verificador aceita somente essa, nesse arquivo.

## Componentes e leiaute

- `shared/ui/`: `Button`, `Input`, `Label`, `Card`, `Alert` (mantém `role="alert"`/`"status"`),
  `Table`, `Badge`, e `cn`. `components.json` na raiz da web.
- Moldura: `header` (nome do produto e seletor) e `main`, largura máxima `48rem`, centralizada, margem
  lateral de 16 px.
- Abaixo de 768 px todo controle tem altura mínima de 44 px.
- Foco visível em todo controle (anel com o token `ring`).
- Estados sempre com texto.
- QR: quadrado, entre 240 e 264 px, imagem dentro de área branca com margem; em 320 px o cartão usa
  espaçamento reduzido para caber.
- Avisos: tabela semântica com quebra de linha; legível em 320 px com cada célula sob o cabeçalho.
- Fontes do sistema; nenhum recurso externo.

## Suíte de navegador (`apps/web/browser/`)

Contra `vite build` e `vite preview` em loopback, com `/api/` simulado e dados sintéticos. Larguras
320, 768, 1280 e 1920 nos dois idiomas; telas: estado (inclusive indisponíveis e desconhecidos),
entrada com erro, sessão em cada estado, QR, orientação sem QR, alertas, avisos vazios e preenchidos.
Asserções: sem rolagem horizontal; nenhum elemento fora da largura ou com texto cortado; controles sem
sobreposição; conteúdo limitado a `48rem` em telas largas; QR ao menos 240 px, quadrado, fundo branco;
abaixo de 768 px controles com ao menos 44 px; teclado alcança e aciona tudo em ordem, com foco
visível e nome acessível; contraste do texto renderizado; troca de idioma com um clique em até 1 s, sem
recarregar, preservando campo digitado, acesso e QR; preferência mantida após recarregar; todas as
requisições para a própria origem (ou `data:`); alterar o valor de um token muda os elementos do papel.
