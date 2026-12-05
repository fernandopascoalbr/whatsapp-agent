# Contrato: armazenamento e organização do backend

## Organização do backend

```text
src/
├── main.ts, app.ts, app.module.ts      # inicialização e composição
├── features/<área>/                    # status, operator, session, notices
│   ├── index.ts                        # única entrada pública da área
│   ├── <área>.module.ts
│   └── controladores, guardas e regras da área
├── integrations/evolution/             # intermediário do serviço externo; index.ts
├── storage/                            # armazenamento; index.ts
│   ├── storage.ts                      # interface, token de injeção, StorageUnavailableError
│   ├── postgres-storage.ts, deadline.ts, migrator.ts, storage.module.ts
│   ├── notices-repository.ts
│   └── migrations/ (index.ts, 0001-create-notice.ts, 0002-import-legacy-notices.ts)
└── shared/                             # config.ts, log.ts, safe-exception.filter.ts, secrets.ts
```

Nomes de arquivos podem ser ajustados pelo dev; as pastas e as regras não.

| Regra | Enunciado |
|---|---|
| `B1-area` | `features/a` importa de `features/b` somente `features/b/index` |
| `B2-shared` | `shared/` não importa `features/`, `integrations/` nem `storage/` |
| `B3-storage` | somente `storage/` importa `pg`; de fora, importa-se somente `storage/index` |
| `B4-integration` | somente `integrations/` chama `fetch`; de fora, importa-se somente o `index` da integração |
| `B5-direction` | `storage/` e `integrations/` não importam `features/` |
| `B6-layout` | arquivos soltos em `src/` somente `main.ts`, `app.ts`, `app.module.ts`; nenhuma pasta vazia |

## Interface

```ts
interface Storage {
  start(): void;                          // inicia a preparação em segundo plano
  stop(): Promise<void>;                  // encerra repetição e conexões
  isPrepared(): boolean;                  // já preparado desde o início do processo
  isAvailable(): Promise<boolean>;        // preparado e consulta da versão esperada dentro do prazo
  readNotices(): Promise<Notices>;        // lança StorageUnavailableError
  recordNotice(event: string): Promise<void>; // idem
}
```

`AppModule.forRoot(config, storage?)` aceita um substituto, usado pelos testes sem Docker.

Configuração: `APP_DB_PASSWORD` (segredo obrigatório); `APP_DB_HOST` (padrão `appdb`), `APP_DB_PORT`
(padrão `5432`). Banco `app` e usuário `app_backend` são constantes.

## Preparação

1. Em transação com trava consultiva: cria `schema_migration` se não existir.
2. Lê as versões. Versão maior que a última conhecida, ou sequência que não seja prefixo da conhecida:
   falha `newer-version`, sem alterar nada.
3. Cada etapa pendente: transação própria (trava, execução, inserção da versão, `COMMIT`); em erro,
   `ROLLBACK` e falha `step`.
4. Cada tentativa tem limite de 10 s; nova tentativa 2 s depois; sem limite de tentativas.

## Uso

- Antes da primeira preparação (ou depois de detectar versão divergente): nenhuma leitura ou gravação;
  `StorageUnavailableError` imediato.
- Depois de preparado, `isAvailable` que encontre versão diferente da esperada devolve falso e reinicia
  a preparação; `isPrepared` continua verdadeiro.
- Prazo de 3500 ms por operação, incluindo obter conexão. Conexão que estourar o prazo ou falhar é
  destruída; uma conexão obtida depois do prazo é descartada sem receber comando.
- Gravação: `BEGIN`; soma atômica; `COMMIT`, cada um enviado após a resposta do anterior.
- Pool e conexões tratam o evento `error` (nunca vira exceção não capturada).

## Logs

Somente mensagens constantes em `shared/log.ts`: preparado; preparação pendente por inacessível,
credencial recusada, etapa com falha (com o número da etapa, constante do código), versão mais nova ou
registro antigo ilegível. Cada uma é escrita quando a causa muda. Nenhum erro do `pg` é impresso.

## Conferência de retenção

`pnpm check:retention` acrescenta, via `docker compose exec -T appdb psql` pelo soquete local
(uso administrativo documentado):

- bancos não modelo: exatamente `postgres` e `app`;
- `postgres`: nenhuma relação fora dos schemas de sistema;
- `app`: nenhum schema além de `public` e os de sistema; relações exatamente `notice`,
  `schema_migration` e as duas chaves primárias; colunas e tipos exatamente os do data-model; nenhuma
  função própria; nenhum objeto grande;
- linhas: `type` dentro do conjunto, `count` não negativo, `(version, name)` conhecidos.

Saída: local (`banco.schema.relação[.coluna]`) e contagens, nunca valores. A conferência de
`notices.json` e das tabelas da Evolution continua.
