# Data Model: Arquitetura da Aplicação

## Armazenamento da aplicação (`appdb`, banco `app`, schema `public`)

Somente estas duas tabelas. Qualquer outra relação, coluna, função, objeto grande, schema ou banco é
reprovado por `pnpm check:retention`.

### `notice` (Registro de aviso)

| Coluna | Tipo | Regra |
|---|---|---|
| `type` | `text` | chave primária; `CHECK (type IN ('messages.upsert','connection.update','other'))` |
| `count` | `bigint` | `NOT NULL`; `CHECK (count >= 0)` |
| `last_received_at` | `timestamptz(3)` | `NOT NULL`; horário de recebimento no backend |

- Evento fora do conjunto fechado é gravado como `other`. Nenhum texto vindo do aviso é gravado.
- Gravação atômica: insere ou soma 1 e mantém o maior horário
  (`INSERT ... ON CONFLICT (type) DO UPDATE`).
- `total` = soma de `count`; `lastReceivedAt` = maior `last_received_at`; sem linhas: `0` e `null`.

### `schema_migration` (Versão da estrutura)

| Coluna | Tipo | Regra |
|---|---|---|
| `version` | `integer` | chave primária; sequência contínua a partir de 1 |
| `name` | `text` | `NOT NULL`; nome constante do código |

| Versão | Nome | Efeito |
|---|---|---|
| 1 | `create-notice` | cria `notice` |
| 2 | `import-legacy-notices` | importa `/data/notices.json` |

Transições do armazenamento:

```text
não preparado --etapas pendentes aplicadas--> preparado e disponível
não preparado --falha (inacessível, credencial, etapa, versão mais nova, leitura)--> não preparado (repete)
preparado     --perda de acesso--> preparado, indisponível --acesso volta--> disponível
```

"Preparado desde o início do processo" nunca volta a falso por indisponibilidade (saúde do backend).

## Registro antigo (`/data/notices.json`, volume `backend_data`, somente leitura)

Formato da 001 ([data-model da 001](../001-project-boilerplate/data-model.md)). Na etapa 2:

| Situação | Resultado |
|---|---|
| não existe (`ENOENT`) | etapa concluída, nenhuma linha |
| lido, conteúdo inválido ou fora do formato (mesma validação da 001) | etapa concluída, nenhuma linha, nada registrado sobre o conteúdo |
| lido e válido | uma linha por tipo presente, com contagem e horário; etapa concluída na mesma transação |
| erro de leitura diferente de `ENOENT` | transação desfeita; etapa continua pendente |

O arquivo nunca é escrito, renomeado ou apagado. `env:clean` apaga o volume.

## Preferência de idioma (somente navegador)

`localStorage`, chave `whatsapp-agent.locale`, valores `en` ou `es`. Outro valor é ignorado. Falha de
leitura ou escrita é ignorada. Nunca vai ao backend.

Resolução: preferência válida guardada; senão a primeira entrada de `navigator.languages` cuja
subetiqueta primária seja `en` ou `es`; senão `en`.

## Mensagem do catálogo

Chave constante e texto não vazio em `en` e `es`. Parâmetros no formato `{nome}`, iguais nos dois.

## Token de cor

Variável `--color-<papel>` em hexadecimal, definida somente em
`apps/web/src/shared/theme/tokens.css`. Papéis em [contracts/ui.md](./contracts/ui.md#tokens).

## Retenção por local

| Local | Conteúdo | Preservado ao parar | Apagado por `env:clean` |
|---|---|---|---|
| `postgres_data` | como na 001 | sim | sim |
| `evolution_instances` | como na 001 | sim | sim |
| `appdb_data` | `notice` e `schema_migration` | sim | sim |
| `backend_data` | `notices.json` anterior à atualização (vazio em ambiente novo) | sim | sim |
| memória do backend | acessos de operador | não | não se aplica |
