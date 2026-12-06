# Data model: Caixa de entrada

## Etapa 5, `create-inbox` (uma transação; sem consultar a integração; repetível)

```sql
ALTER TABLE connection
  ADD COLUMN retention_days smallint NOT NULL DEFAULT 30 CHECK (retention_days BETWEEN 1 AND 180),
  ADD COLUMN accepted_version smallint,            -- versão do texto aceito (constante no código)
  ADD COLUMN accepted_at timestamp(3) with time zone,
  ADD COLUMN collect_from timestamp(3) with time zone, -- início da coleta: maior entre vínculo, aceite, reativação
  ADD COLUMN seal integer NOT NULL DEFAULT 0,
  ADD COLUMN erase_seal integer NOT NULL DEFAULT 0, -- conteúdo com seal < erase_seal está para apagar
  ADD COLUMN sealed_at timestamp(3) with time zone; -- última redefinição que selou

CREATE TABLE contact (
  id uuid PRIMARY KEY,
  connection_id uuid NOT NULL REFERENCES connection,
  seal integer NOT NULL,
  number text NOT NULL CHECK (number ~ '^[0-9]{5,20}$'),
  name text CHECK (char_length(name) <= 256),
  created_at timestamp(3) with time zone NOT NULL
);
CREATE UNIQUE INDEX contact_key ON contact (connection_id, seal, number);

CREATE TABLE conversation (
  id uuid PRIMARY KEY,
  connection_id uuid NOT NULL REFERENCES connection,
  seal integer NOT NULL,
  kind text NOT NULL CHECK (kind IN ('direct', 'group')),
  contact_id uuid REFERENCES contact,              -- direct
  group_jid text CHECK (char_length(group_jid) <= 64),  -- group
  group_name text CHECK (char_length(group_name) <= 256),
  group_name_at timestamp(3) with time zone,       -- última obtenção do nome
  last_at timestamp(3) with time zone NOT NULL,
  CHECK ((kind = 'direct') = (contact_id IS NOT NULL)),
  CHECK ((kind = 'group') = (group_jid IS NOT NULL))
);
CREATE UNIQUE INDEX conversation_contact_key ON conversation (connection_id, seal, contact_id)
  WHERE contact_id IS NOT NULL;
CREATE UNIQUE INDEX conversation_group_key ON conversation (connection_id, seal, group_jid)
  WHERE group_jid IS NOT NULL;
CREATE INDEX conversation_list ON conversation (connection_id, seal, last_at DESC, id DESC);

CREATE TABLE message (
  id uuid PRIMARY KEY,
  connection_id uuid NOT NULL REFERENCES connection,
  conversation_id uuid NOT NULL REFERENCES conversation,
  seal integer NOT NULL,
  external_id text CHECK (char_length(external_id) <= 128),   -- nulo até a confirmação do envio
  at timestamp(3) with time zone NOT NULL,         -- min(horário bruto, chegada)
  origin text NOT NULL,                            -- 'received' | 'phone' | 'platform' (sem CHECK: a 006 acrescenta)
  kind text NOT NULL,                              -- text|image|audio|video|document|sticker|location|contact|unsupported
  text text CHECK (char_length(text) <= 65536),
  text_truncated boolean NOT NULL DEFAULT false,
  author_name text CHECK (char_length(author_name) <= 256),   -- grupo
  author_number text CHECK (author_number ~ '^[0-9]{5,20}$'), -- grupo
  media_bytes bigint,                              -- tamanho informado (não-imagem) ou real (imagem guardada)
  media_state text CHECK (media_state IN ('stored', 'not_stored')),
  media_reason text CHECK (media_reason IN ('too_large','quota','not_delivered','not_image','dimensions')),
  image_mime text CHECK (image_mime IN ('image/jpeg', 'image/png', 'image/webp')),
  image_bytes integer,
  image_width integer,
  image_height integer,
  send_state text CHECK (send_state IN ('sending','sent','failed','unconfirmed')), -- só origin = 'platform'
  send_error text CHECK (send_error IN ('INTEGRATION_UNAVAILABLE', 'REJECTED')),
  send_key uuid,
  send_key_at timestamp(3) with time zone
);
CREATE UNIQUE INDEX message_external_key ON message (connection_id, seal, external_id)
  WHERE external_id IS NOT NULL;
CREATE UNIQUE INDEX message_send_key ON message (connection_id, seal, send_key)
  WHERE send_key IS NOT NULL;
CREATE INDEX message_thread ON message (conversation_id, at DESC, id DESC);
CREATE INDEX message_media ON message (connection_id, seal, at DESC, id DESC) WHERE kind <> 'text' AND kind <> 'unsupported';
CREATE INDEX message_expiry ON message (connection_id, at);
CREATE INDEX message_quota ON message (connection_id) INCLUDE (image_bytes) WHERE media_state = 'stored';

CREATE TABLE image_file (
  message_id uuid PRIMARY KEY REFERENCES message ON DELETE CASCADE,
  data bytea NOT NULL
);
```

Existentes na atualização: `retention_days` 30, sem aceite (`accepted_version` nulo) e `collect_from`
nulo: nenhuma coleta até o aceite (US6.1). `notice` não muda. Nenhuma outra tabela da 004 muda.
Chaves estrangeiras sem `ON DELETE` (exceto `image_file`): conversa e contato são apagados pelo descarte, que apaga mensagens antes (a
ordem é do código, testada); só `image_file` cascateia.

## Vigência e leitura

Toda leitura, de uma conta `A`, parte de `connection c WHERE c.account_id = A` e exige em cada
tabela de conteúdo `x.connection_id = c.id AND x.seal = c.seal`; mensagens exigem também
`m.at > $now - c.retention_days dias` (ilegível ao vencer, antes do apagamento físico). Um único
módulo (`storage/inbox-sql.ts`) concentra esses fragmentos; nenhum outro módulo escreve SQL de
leitura de conteúdo (teste de varredura do código-fonte reprova um `FROM message` fora dele).

## Coleta ativa (decidida e gravada na mesma transação)

`connection.link_state = 'linked'` e `link_name = <instância do aviso>`; `account_id` não nulo e conta
`active`; `accepted_version = CURRENT_ACCEPT_VERSION`; `collect_from` não nulo e horário bruto
`>= collect_from`. `collect_from` recebe `now` em: `beginLink` (início do vínculo), aceite e
reativação da conta. Aviso de mensagem sem coleta ativa: só conta (como na 004).

## Interface do armazenamento (`storage/inbox.ts`)

```ts
export interface InboundMessage {
  externalId: string; fromMe: boolean; rawAt: Date; kind: MessageKind; text: string | null;
  textTruncated: boolean; mediaBytes: number | null;
  chat: { kind: 'direct'; number: string; name: string | null }
      | { kind: 'group'; jid: string; authorNumber: string | null; authorName: string | null };
  image?: { mime: string; width: number; height: number; data: Buffer }
        | { reason: 'too_large' | 'not_delivered' | 'not_image' | 'dimensions' };
}
export interface InboxStore {
  settings(accountId: string, now: Date): Promise<InboxSettings | undefined>;
  accept(accountId: string, version: number, access: Buffer, now: Date): Promise<boolean>;
  setRetention(accountId: string, days: number, access: Buffer, now: Date): Promise<boolean>;
  erase(accountId: string, access: Buffer, now: Date): Promise<boolean>;
  conversations(accountId: string, page: Page, now: Date): Promise<Paged<ConversationItem>>;
  messages(accountId: string, conversationId: string, page: Page, now: Date): Promise<Paged<MessageItem> | undefined>;
  contacts(accountId: string, page: Page, now: Date): Promise<Paged<ContactItem>>;
  media(accountId: string, kind: MessageKind | undefined, page: Page, now: Date): Promise<Paged<MediaItem>>;
  image(accountId: string, messageId: string, now: Date): Promise<{ mime: string; data: Buffer } | undefined>;
  beginSend(input: BeginSend): Promise<SendStart>;      // linha `sending`, ou existente
  finishSend(input: FinishSend): Promise<'sent' | 'dropped'>;
  failSend(messageId: string, state: 'failed' | 'unconfirmed', error: SendError | null): Promise<void>;
  setGroupName(linkName: string, jid: string, name: string, now: Date): Promise<void>;
  purge(now: Date): Promise<void>;                      // um passo; o serviço repete até esgotar
}
// Storage
recordNotice(linkName: string, event: string, pending: boolean, message?: InboundMessage, now?: Date):
  Promise<{ counted: boolean; stored: boolean; needsGroupName?: string }>;
// AccountStore
replacePassword(id, hash, mustChange, attemptKey, requester?: { token: Buffer; now: Date; sealAt?: Date }): Promise<boolean>;
setActive(id, active, now?: Date): Promise<void>;     // reativar grava collect_from
// ConnectionStore
beginLink(accountId, name, access, now, accept?: number): Promise<boolean>; // aceite junto, se vier
```

`Page` é cursor opaco `(at|last_at, id)` mais `limit` (padrão 50, máximo 100); `Paged` devolve
`{ items, next }`. Todas as operações têm o prazo de 3,5 s e falham com `StorageUnavailableError`.

## Transações

- **Coleta** (`recordNotice` com mensagem): `BEGIN`; ler `account_id` pela instância (sem trava);
  `SELECT ... FROM account WHERE id AND active FOR SHARE`; `SELECT ... FROM connection WHERE id AND
  link_name = $1 FOR UPDATE`; avaliar a coleta ativa; pausa de teste `collect:locked`; contar o aviso
  (mesma regra de vigência da 004, `pending`); se ativa: quota, contato e conversa (`INSERT ... ON
  CONFLICT DO UPDATE` para o nome e `last_at`), adoção de `unconfirmed`, mensagem `ON CONFLICT DO
  NOTHING` por `(connection_id, seal, external_id)`, imagem. Repetição (nenhuma linha nova) **não
  conta** o aviso. `COMMIT`.
- **Selagem**: dentro de `replacePassword` com `sealAt`, depois de travar conta alvo e acesso:
  `UPDATE connection SET seal = seal + 1, sealed_at = $sealAt WHERE account_id = $id`; pausa
  `seal:before-commit`; `COMMIT` junto com senha, acessos e bloqueio. Conta sem conexão: 0 linhas,
  mesma resposta.
- **Reativação**: `setActive(true)` grava `collect_from = now` da conexão da conta, depois de travar a
  conta. **Desativação** só trava a conta (`UPDATE account`), que conflita com `FOR SHARE` da coleta.
- **Aceite**, **retenção** e **apagar tudo**: `lockAccess` do acesso da dona, `connection FOR UPDATE`,
  `UPDATE`. Apagar tudo: `seal = seal + 1, erase_seal = seal`.
- **Descarte**: ver research R12.

Ordem de travas, nunca invertida: conta, depois acesso, depois linha da conexão.

## Retenção (resumo para `docs/architecture.md`)

Conteúdo declarado: contato (número, nome), conversa (nome do grupo), mensagem (texto, autor, tipo,
tamanho, estado de envio, chave de envio), imagem (arquivo e metadados), configuração (retenção,
aceite, selo). Tudo por conexão, medido por `at`, apagado em até 1 hora. Fora do prazo: restos físicos
(FR-022), `evolution_instances`, celular. Evolution segue sem gravar mensagens.
