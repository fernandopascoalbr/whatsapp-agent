# Data model: Conexão de WhatsApp por conta

## Etapa 4, `create-connection`

```sql
CREATE TABLE connection (
  id uuid PRIMARY KEY,
  account_id uuid REFERENCES account,          -- NULL: reservada ao administrador por criar
  link_name text CHECK (link_name ~ '^(operator|wa-[0-9a-f]{32})$'),
  link_state text CHECK (link_state IN ('creating', 'linked', 'ending')),
  CHECK ((link_name IS NULL) = (link_state IS NULL))
);
CREATE UNIQUE INDEX connection_account_key ON connection (account_id);        -- uma por conta
CREATE UNIQUE INDEX connection_unowned_key ON connection ((true)) WHERE account_id IS NULL;
CREATE UNIQUE INDEX connection_link_name_key ON connection (link_name);
```

Dados, na mesma transação:

1. se há administrador ou alguma linha em `notice`: inserir uma conexão (`gen_random_uuid()`, o
   administrador ou `NULL`, `operator`, `linked`);
2. `notice` ganha `connection_id uuid REFERENCES connection`; as linhas existentes recebem a conexão
   do passo 1; a coluna vira `NOT NULL` e a chave primária passa a `(connection_id, type)`.

Nenhuma outra tabela muda. Ambiente novo: nenhuma linha.

## Vigência

| Linha | Vigente |
|---|---|
| `link_state` `linked` ou `ending` | sim |
| `creating` e o nome está pendente neste processo | sim |
| `creating` fora do conjunto, ou sem vínculo | não |

Transições: ausente ou qualquer → `creating` (nome novo) → `linked`; `linked` → `ending` → ausente;
`ending` → `ending` (repetir); `creating` → ausente (falha). Toda transição é condicionada ao nome.

## Interface do armazenamento

```ts
export type LinkState = 'creating' | 'linked' | 'ending';
export interface Link { name: string; state: LinkState }

export interface ConnectionStore {
  /** Vínculo gravado na conexão da conta, vigente ou não. */
  findLink(accountId: string): Promise<Link | undefined>;
  /** Cria a conexão se faltar e grava `creating`; só se o acesso ainda vale. */
  beginLink(accountId: string, name: string, access: Buffer, now: Date): Promise<boolean>;
  /** `ending` no vínculo `name` da conta; só se o acesso (de quem pede) ainda vale. */
  beginEnding(accountId: string, name: string, access: Buffer, now: Date): Promise<boolean>;
  /** `creating` → `linked`, pelo nome. */
  confirmLink(name: string): Promise<void>;
  /** Remove o vínculo, pelo nome; conexão e avisos ficam. */
  clearLink(name: string): Promise<void>;
  /** Para a conferência de resíduo: existe alguma conexão e quais vínculos estão gravados. */
  links(): Promise<{ anyConnection: boolean; links: Link[] }>;
  /** Cria a conexão sem dono com `operator` somente se não existe conexão alguma. */
  adoptPreserved(): Promise<void>;
}

// Storage
readNotices(accountId: string): Promise<Notices>;           // sem conexão: registro vazio
/** `false`: nenhum vínculo vigente com esse nome; nada gravado. */
recordNotice(linkName: string, event: string, pending: boolean): Promise<boolean>;
readonly connections: ConnectionStore;

// AccountStore
replacePassword(id, hash, mustChange, attemptKey, requester?: { token: Buffer; now: Date }): Promise<boolean>;
changePassword(id, expectedHash, hash, keep, now: Date): Promise<boolean>;
```

Regras de transação:

- `create` de administrador: sob `pg_advisory_xact_lock` próprio (o mesmo de `adoptPreserved`),
  inserir a conta; criada, dar a ela a conexão sem dono; não havendo conexão alguma, inserir a dele
  com `operator`/`linked`.
- Condição de acesso: linha de `access` com o hash, não expirada em `now`, de conta ativa, travada
  (`FOR SHARE`) até o fim da transação.
- Gravação de senha com acesso: travar a conta alvo (`FOR NO KEY UPDATE`), depois o acesso, então
  gravar; sem acesso, nada muda e devolve `false`.
- `recordNotice`: a soma é feita a partir de `SELECT ... FROM connection WHERE link_name = $1 AND
  (link_state <> 'creating' OR $pending) FOR SHARE`, sem janela entre conferir e somar.

## Retenção

`connection`: identificador, conta, nome de instância (aleatório ou `operator`) e situação. Nenhum
número, nome de perfil ou QR code. Linha de conexão e avisos não são apagados nesta feature. Resíduo
fica somente na integração, até a remoção se concluir; os nomes não vigentes não são guardados.
