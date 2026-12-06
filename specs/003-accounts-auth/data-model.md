# Data model

Etapa 3, `create-accounts`, em `apps/backend/src/storage/migrations/0003-create-accounts.ts`. Cria as
três tabelas; não altera `notice` nem `schema_migration`. Declarar também em
`infra/scripts/check-retention.mjs`.

## `account`

| Coluna | Tipo | Regra |
|---|---|---|
| `id` | `uuid` PK | gerado pelo backend; nunca sai em resposta |
| `name` | `text NOT NULL` | `CHECK (name ~ '^[A-Za-z0-9._-]{3,32}$')`; como digitado na criação; imutável |
| `password_hash` | `text NOT NULL` | `scrypt$N$r$p$sal$hash` |
| `role` | `text NOT NULL` | `CHECK (role IN ('administrator','common'))` |
| `active` | `boolean NOT NULL` | |
| `must_change_password` | `boolean NOT NULL` | senha provisória |
| `created_at` | `timestamptz(3) NOT NULL` | |

`CHECK (role = 'common' OR (active AND NOT must_change_password))`.
Índices: `account_name_key` único em `lower(name)`; `account_single_administrator` único em `(role)
WHERE role = 'administrator'`.

## `access`

`token_hash bytea` PK (`octet_length = 32`), `account_id uuid NOT NULL REFERENCES account`,
`created_at` e `expires_at timestamptz(3) NOT NULL` (`created_at` + 8 h). Índice
`access_account_id_idx`. Encerrar = apagar.

## `login_attempt`

`name_key bytea` PK (32 bytes, HMAC), `failed_at timestamptz(3)[] NOT NULL`,
`pending_at timestamptz(3)[] NOT NULL`, `locked_until timestamptz(3)`,
`expires_at timestamptz(3) NOT NULL` (quando a linha perde todo efeito). Linha sem efeito é apagada.

## Regras de entrada

- Nome: `^[A-Za-z0-9._-]{3,32}$`, comparação sem maiúsculas.
- Senha: 12 a 128 pontos de código após NFC; diferente do nome, sem maiúsculas.
- No login: nome de 1 a 32 e senha de 1 a 128; fora disso `400`, sem tentativa contada.

## Interface do armazenamento (`storage/accounts.ts`, exposta como `Storage.accounts`)

```ts
interface AccountStore {
  hasAdministrator(): Promise<boolean>;
  findAdministrator(): Promise<StoredAccount | undefined>;
  findByName(name: string): Promise<StoredAccount | undefined>; // sem diferenciar maiúsculas
  list(): Promise<AccountSummary[]>; // name, role, active, createdAt; ordem de criação
  create(account: NewAccount): Promise<'created' | 'name-in-use' | 'administrator-exists'>;
  setActive(id: string, active: boolean): Promise<void>; // desativar apaga os acessos
  // grava senha e marca; apaga acessos e o controle de tentativas, em uma transação
  replacePassword(id: string, hash: string, mustChange: boolean, attemptKey: Buffer): Promise<void>;
  // troca pela própria pessoa: só se o hash ainda é o conferido; mantém `keep` e apaga os demais
  changePassword(id: string, expectedHash: string, hash: string, keep: Buffer): Promise<boolean>;
  openAccess(id: string, expectedHash: string, token: Buffer, now: Date, expiresAt: Date): Promise<boolean>;
  findAccess(token: Buffer, now: Date): Promise<StoredAccount | undefined>; // só ativa e não expirado
  endAccess(token: Buffer): Promise<void>;
  updateAttempts<T>(key: Buffer, change: (state: AttemptState | undefined) => { state: AttemptState | undefined; result: T }): Promise<T>;
  purgeExpired(now: Date): Promise<void>;
}
```

Todas usam o prazo de 3,5 s e falham com `StorageUnavailableError`. O instante vem do backend (os
testes controlam o relógio).
