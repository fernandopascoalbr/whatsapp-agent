/** Fragmentos de SQL sobre o conteúdo da caixa de entrada: único lugar com leitura de `message`. */
import {
  type ContactItem,
  type ConversationItem,
  type Cursor,
  IMAGE_QUOTA_BYTES,
  type MediaItem,
  type MessageItem,
  type MessageKind,
  type Page,
  type Paged,
} from './inbox.js';
import type { Query } from './migrations/index.js';

/** A mensagem já guardada nesse selo, pelo identificador externo (repetição do aviso). */
export async function messageExists(
  query: Query,
  connectionId: string,
  seal: number,
  externalId: string,
): Promise<boolean> {
  const { rows } = await query(
    'SELECT 1 FROM message WHERE connection_id = $1 AND seal = $2 AND external_id = $3',
    [connectionId, seal, externalId],
  );
  return rows.length > 0;
}

/** Cabe mais `bytes` de imagem na conexão? Soma tudo o que está guardado, inclusive selado. */
export async function fitsQuota(query: Query, connectionId: string, bytes: number): Promise<boolean> {
  const { rows } = await query(
    `SELECT COALESCE(SUM(image_bytes), 0)::bigint AS used FROM message
     WHERE connection_id = $1 AND media_state = 'stored'`,
    [connectionId],
  );
  return Number(rows[0]?.used ?? 0) + bytes <= IMAGE_QUOTA_BYTES;
}

/** Colunas lidas de `message` para montar um `MessageItem`. */
const ITEM_COLUMNS = `m.id, m.origin, m.kind, m.text, m.text_truncated, m.at, m.author_name,
  m.author_number, m.media_bytes, m.media_state, m.media_reason, m.image_width, m.image_height,
  m.send_state, m.send_error`;

export function messageItem(row: Record<string, unknown>): MessageItem {
  const state = row.media_state as 'stored' | 'not_stored' | null;
  return {
    id: row.id as string,
    origin: row.origin as string,
    kind: row.kind as MessageKind,
    text: row.text as string | null,
    truncated: row.text_truncated as boolean,
    at: row.at as Date,
    authorName: row.author_name as string | null,
    authorNumber: row.author_number as string | null,
    bytes: row.media_bytes === null ? null : Number(row.media_bytes),
    image:
      state === null
        ? null
        : {
            state,
            ...(row.media_reason ? { reason: row.media_reason as string } : {}),
            ...(row.image_width ? { width: row.image_width as number, height: row.image_height as number } : {}),
          },
    send: row.send_state
      ? { state: row.send_state as string, ...(row.send_error ? { error: row.send_error as string } : {}) }
      : null,
  };
}

/** A linha de envio dessa chave no selo vigente, com o que decide repetição e conflito. */
export async function sendByKey(query: Query, connectionId: string, seal: number, key: string) {
  const { rows } = await query(
    `SELECT ${ITEM_COLUMNS}, m.conversation_id FROM message m
     WHERE m.connection_id = $1 AND m.seal = $2 AND m.send_key = $3`,
    [connectionId, seal, key],
  );
  const row = rows[0];
  return row ? { item: messageItem(row), conversationId: row.conversation_id as string } : undefined;
}

/** A mensagem pelo identificador, no formato da leitura. */
export async function itemById(query: Query, id: string): Promise<MessageItem | undefined> {
  const { rows } = await query(`SELECT ${ITEM_COLUMNS} FROM message m WHERE m.id = $1`, [id]);
  return rows[0] ? messageItem(rows[0]) : undefined;
}

/** O envio `unconfirmed` mais antigo da conversa, de texto igual e com até `maxAgeMs`. */
export async function adoptable(
  query: Query,
  connectionId: string,
  seal: number,
  conversationId: string,
  text: string,
  now: Date,
  maxAgeMs: number,
): Promise<string | undefined> {
  const { rows } = await query(
    `SELECT m.id FROM message m
     WHERE m.connection_id = $1 AND m.seal = $2 AND m.conversation_id = $3 AND m.origin IN ('platform', 'agent')
       AND m.send_state = 'unconfirmed' AND m.external_id IS NULL AND m.text = $4 AND m.at >= $5
     ORDER BY m.at, m.id LIMIT 1 FOR UPDATE`,
    [connectionId, seal, conversationId, text, new Date(now.getTime() - maxAgeMs)],
  );
  return rows[0]?.id as string | undefined;
}

// ---- Leituras. Toda leitura parte da conexão da conta e exige o selo vigente e o prazo (data-model).

/** Vencimento das mensagens: ilegíveis ao passar do prazo, antes do apagamento físico. */
const CUTOFF = "$2::timestamptz - c.retention_days * interval '1 day'";

/** Parâmetros da consulta: `$1` conta, `$2` agora; `add` acrescenta e devolve o marcador. */
function params(accountId: string, now: Date) {
  const values: unknown[] = [accountId, now];
  return { values, add: (value: unknown) => `$${values.push(value)}` };
}

/** Condição `(coluna de horário, coluna de id) < cursor`, ou nada na primeira página. */
function after(page: Page, args: ReturnType<typeof params>, at: string, id: string): string {
  if (!page.before) return '';
  return `AND (${at}, ${id}) < (${args.add(page.before.at)}::timestamptz, ${args.add(page.before.id)}::uuid)`;
}

function paged<T>(rows: T[], page: Page, cursorOf: (row: T) => Cursor): Paged<T> {
  const items = rows.slice(0, page.limit);
  const last = items[items.length - 1];
  return { items, next: rows.length > page.limit && last ? cursorOf(last) : null };
}

const limitOf = (page: Page) => page.limit + 1;

export async function readConversations(query: Query, accountId: string, page: Page, now: Date) {
  const args = params(accountId, now);
  const cursor = after(page, args, 'cv.last_at', 'cv.id');
  const { rows } = await query(
    `SELECT cv.id, cv.contact_id, cv.kind, cv.group_name, ct.name AS contact_name, ct.number, cv.last_at,
            lm.kind AS last_kind, lm.text AS last_text, lm.origin AS last_origin,
            (mk.number IS NOT NULL) AS manual
     FROM connection c
     JOIN conversation cv ON cv.connection_id = c.id AND cv.seal = c.seal
     LEFT JOIN contact ct ON ct.id = cv.contact_id
     LEFT JOIN contact_mark mk ON mk.connection_id = c.id AND mk.number = ct.number
     LEFT JOIN LATERAL (
       SELECT m.kind, left(m.text, 200) AS text, m.origin FROM message m
       WHERE m.conversation_id = cv.id AND m.seal = c.seal AND m.at > ${CUTOFF}
       ORDER BY m.at DESC, m.id DESC LIMIT 1) lm ON true
     WHERE c.account_id = $1 AND cv.last_at > ${CUTOFF} ${cursor}
     ORDER BY cv.last_at DESC, cv.id DESC LIMIT ${limitOf(page)}`,
    args.values,
  );
  const items: ConversationItem[] = rows.map((row) => ({
    id: row.id as string,
    kind: row.kind as ConversationItem['kind'],
    name: (row.kind === 'group' ? row.group_name : row.contact_name) as string | null,
    number: row.number as string | null,
    ...(row.kind === 'direct' ? { contactId: row.contact_id as string, manual: row.manual === true } : {}),
    lastAt: row.last_at as Date,
    last: row.last_kind
      ? { kind: row.last_kind as MessageKind, text: row.last_text as string | null, origin: row.last_origin as string }
      : null,
  }));
  return paged(items, page, (item) => ({ at: item.lastAt, id: item.id }));
}

export async function readMessages(
  query: Query,
  accountId: string,
  conversationId: string,
  page: Page,
  now: Date,
): Promise<Paged<MessageItem> | undefined> {
  const owned = await query(
    `SELECT 1 FROM connection c JOIN conversation cv ON cv.connection_id = c.id AND cv.seal = c.seal
     WHERE c.account_id = $1 AND cv.id = $3 AND cv.last_at > ${CUTOFF}`,
    [accountId, now, conversationId],
  );
  if (owned.rows.length === 0) return undefined;
  const args = params(accountId, now);
  const thread = args.add(conversationId);
  const cursor = after(page, args, 'm.at', 'm.id');
  const { rows } = await query(
    `SELECT ${ITEM_COLUMNS}
     FROM connection c
     JOIN message m ON m.connection_id = c.id AND m.seal = c.seal
     WHERE c.account_id = $1 AND m.conversation_id = ${thread} AND m.at > ${CUTOFF} ${cursor}
     ORDER BY m.at DESC, m.id DESC LIMIT ${limitOf(page)}`,
    args.values,
  );
  const items: MessageItem[] = rows.map(messageItem);
  return paged(items, page, (item) => ({ at: item.at, id: item.id }));
}

export async function readContacts(query: Query, accountId: string, page: Page, now: Date, manualOnly = false) {
  const args = params(accountId, now);
  const cursor = after(page, args, 'cv.last_at', 'cv.id');
  const { rows } = await query(
    `SELECT ct.id, cv.id AS conversation_id, ct.name, ct.number, cv.last_at, (mk.number IS NOT NULL) AS manual
     FROM connection c
     JOIN conversation cv ON cv.connection_id = c.id AND cv.seal = c.seal AND cv.kind = 'direct'
     JOIN contact ct ON ct.id = cv.contact_id
     LEFT JOIN contact_mark mk ON mk.connection_id = c.id AND mk.number = ct.number
     WHERE c.account_id = $1 AND cv.last_at > ${CUTOFF} ${manualOnly ? 'AND mk.number IS NOT NULL' : ''} ${cursor}
     ORDER BY cv.last_at DESC, cv.id DESC LIMIT ${limitOf(page)}`,
    args.values,
  );
  const items = rows.map((row) => ({
    id: row.id as string,
    conversationId: row.conversation_id as string,
    name: row.name as string | null,
    number: row.number as string,
    manual: row.manual === true,
    lastAt: row.last_at as Date,
  }));
  const result = paged(items, page, (item) => ({ at: item.lastAt, id: item.conversationId }));
  return {
    items: result.items.map((item): ContactItem => ({
      id: item.id,
      conversationId: item.conversationId,
      name: item.name,
      number: item.number,
      manual: item.manual,
    })),
    next: result.next,
  };
}

export async function readMedia(
  query: Query,
  accountId: string,
  kind: MessageKind | undefined,
  page: Page,
  now: Date,
) {
  const args = params(accountId, now);
  const cursor = after(page, args, 'm.at', 'm.id');
  const filter = kind ? `AND m.kind = ${args.add(kind)}` : '';
  const { rows } = await query(
    `SELECT m.id, m.conversation_id, m.kind, m.media_bytes, m.text, m.at, m.media_state
     FROM connection c
     JOIN message m ON m.connection_id = c.id AND m.seal = c.seal
     WHERE c.account_id = $1 AND m.kind <> 'text' AND m.kind <> 'unsupported'
       AND m.at > ${CUTOFF} ${cursor} ${filter}
     ORDER BY m.at DESC, m.id DESC LIMIT ${limitOf(page)}`,
    args.values,
  );
  const items: MediaItem[] = rows.map((row) => ({
    messageId: row.id as string,
    conversationId: row.conversation_id as string,
    kind: row.kind as MessageKind,
    bytes: row.media_bytes === null ? null : Number(row.media_bytes),
    caption: row.text as string | null,
    at: row.at as Date,
    imageState: row.kind === 'image' ? (row.media_state as MediaItem['imageState']) : null,
  }));
  return paged(items, page, (item) => ({ at: item.at, id: item.messageId }));
}

/** Único ponto que lê `image_file`. */
export async function readImage(query: Query, accountId: string, messageId: string, now: Date) {
  const { rows } = await query(
    `SELECT m.image_mime, f.data
     FROM connection c
     JOIN message m ON m.connection_id = c.id AND m.seal = c.seal
     JOIN image_file f ON f.message_id = m.id
     WHERE c.account_id = $1 AND m.id = $3 AND m.media_state = 'stored' AND m.at > ${CUTOFF}`,
    [accountId, now, messageId],
  );
  const row = rows[0];
  return row ? { mime: row.image_mime as string, data: row.data as Buffer } : undefined;
}
