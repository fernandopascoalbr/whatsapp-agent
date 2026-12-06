import { randomUUID } from 'node:crypto';
import { obsoleteDrafts, ownerTookOver, scheduleTrigger } from './agent-sql.js';
import { adoptable, fitsQuota, messageExists } from './inbox-sql.js';
import { CURRENT_ACCEPT_VERSION, type Hooks, type InboundMessage, type RecordResult } from './inbox.js';
import type { Query } from './migrations/index.js';
import { transaction } from './transaction.js';

const HOUR = 3_600_000;
/** Um envio sem confirmação é adotado por um aviso `fromMe` de texto igual até esse prazo (R8). */
const ADOPT_MS = 10 * 60_000;
const NONE: RecordResult = { counted: false, stored: false };
const REPEATED: RecordResult = { counted: false, stored: false, repeated: true };

interface Locked {
  id: string;
  seal: number;
  state: string | null;
  acceptedVersion: number | null;
  collectFrom: Date | null;
}

/**
 * Coleta de um aviso, em uma transação (data-model "Transações"). Ordem de travas: conta
 * (`FOR SHARE`), depois a linha da conexão (`FOR UPDATE`). A condição de coleta é avaliada e gravada
 * com as duas travadas: quem a altera termina antes (a coleta vê o novo estado) ou depois (a mensagem
 * já está guardada).
 */
export function ingest(
  query: Query,
  linkName: string,
  type: string,
  pending: boolean,
  message: InboundMessage | undefined,
  now: Date,
  hooks: Hooks | undefined,
): Promise<RecordResult> {
  return transaction(query, async () => {
    // O caractere nulo, que o banco recusa, não existe em nome algum.
    const name = linkName.replaceAll('\0', ' ');
    const owner = await query('SELECT account_id FROM connection WHERE link_name = $1', [name]);
    if (owner.rows.length === 0) return NONE;
    const accountId = owner.rows[0]?.account_id as string | null;
    let active = false;
    if (accountId) {
      const account = await query('SELECT 1 FROM account WHERE id = $1 AND active FOR SHARE', [accountId]);
      active = account.rows.length > 0;
    }
    const { rows } = await query(
      `SELECT id, seal, link_state, accepted_version, collect_from FROM connection
       WHERE link_name = $1 AND account_id IS NOT DISTINCT FROM $2::uuid FOR UPDATE`,
      [name, accountId],
    );
    const row = rows[0];
    if (!row) return NONE;
    const locked: Locked = {
      id: row.id as string,
      seal: row.seal as number,
      state: row.link_state as string | null,
      acceptedVersion: row.accepted_version as number | null,
      collectFrom: row.collect_from as Date | null,
    };
    await hooks?.at('collect:locked');
    if (locked.state === 'creating' && !pending) return NONE;

    let stored = false;
    let needsGroupName: string | undefined;
    if (message && active && collects(locked, message)) {
      if (await messageExists(query, locked.id, locked.seal, message.externalId)) return REPEATED;
      needsGroupName = await store(query, locked, message, now);
      stored = true;
    }
    await query(
      `INSERT INTO notice (connection_id, type, count, last_received_at)
       VALUES ($1, $2, 1, $3)
       ON CONFLICT (connection_id, type) DO UPDATE SET count = notice.count + 1,
         last_received_at = GREATEST(notice.last_received_at, EXCLUDED.last_received_at)`,
      [locked.id, type, now],
    );
    return needsGroupName ? { counted: true, stored, needsGroupName } : { counted: true, stored };
  });
}

function collects(locked: Locked, message: InboundMessage): boolean {
  return (
    locked.state === 'linked' &&
    locked.acceptedVersion === CURRENT_ACCEPT_VERSION &&
    locked.collectFrom !== null &&
    message.rawAt >= locked.collectFrom
  );
}

/** Contato, conversa, mensagem e imagem; devolve o JID do grupo que precisa de nome. */
async function store(
  query: Query,
  locked: Locked,
  message: InboundMessage,
  now: Date,
): Promise<string | undefined> {
  const at = message.rawAt < now ? message.rawAt : now;
  const { chat } = message;
  let conversationId: string;
  let needsGroupName: string | undefined;
  let authorName: string | null = null;
  let authorNumber: string | null = null;
  if (chat.kind === 'direct') {
    const contact = await query(
      `INSERT INTO contact (id, connection_id, seal, number, name, created_at)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (connection_id, seal, number) DO UPDATE
         SET name = COALESCE(EXCLUDED.name, contact.name)
       RETURNING id`,
      [randomUUID(), locked.id, locked.seal, chat.number, chat.name, now],
    );
    const conversation = await query(
      `INSERT INTO conversation (id, connection_id, seal, kind, contact_id, last_at)
       VALUES ($1, $2, $3, 'direct', $4, $5)
       ON CONFLICT (connection_id, seal, contact_id) WHERE contact_id IS NOT NULL DO UPDATE
         SET last_at = GREATEST(conversation.last_at, EXCLUDED.last_at)
       RETURNING id`,
      [randomUUID(), locked.id, locked.seal, contact.rows[0]?.id, at],
    );
    conversationId = conversation.rows[0]?.id as string;
  } else {
    authorName = chat.authorName;
    authorNumber = chat.authorNumber;
    const conversation = await query(
      `INSERT INTO conversation (id, connection_id, seal, kind, group_jid, last_at)
       VALUES ($1, $2, $3, 'group', $4, $5)
       ON CONFLICT (connection_id, seal, group_jid) WHERE group_jid IS NOT NULL DO UPDATE
         SET last_at = GREATEST(conversation.last_at, EXCLUDED.last_at)
       RETURNING id, group_name, group_name_at`,
      [randomUUID(), locked.id, locked.seal, chat.jid, at],
    );
    const row = conversation.rows[0] as Record<string, unknown>;
    conversationId = row.id as string;
    const named = row.group_name_at as Date | null;
    if (row.group_name === null || named === null || now.getTime() - named.getTime() > HOUR) {
      needsGroupName = chat.jid;
    }
  }

  if (message.fromMe && chat.kind === 'direct' && message.kind === 'text' && message.text !== null) {
    const adopted = await adoptable(query, locked.id, locked.seal, conversationId, message.text, now, ADOPT_MS);
    if (adopted) {
      await query(
        `UPDATE message SET external_id = $2, send_state = 'sent', send_error = NULL WHERE id = $1`,
        [adopted, message.externalId],
      );
      return needsGroupName;
    }
  }

  let media: { state: string | null; reason: string | null; bytes: number | null } = {
    state: null,
    reason: null,
    bytes: message.mediaBytes,
  };
  let file: Buffer | undefined;
  const image = message.image;
  if (image && 'reason' in image) {
    media = { state: 'not_stored', reason: image.reason, bytes: message.mediaBytes };
  } else if (image) {
    if (await fitsQuota(query, locked.id, image.data.length)) {
      media = { state: 'stored', reason: null, bytes: image.data.length };
      file = image.data;
    } else {
      media = { state: 'not_stored', reason: 'quota', bytes: message.mediaBytes ?? image.data.length };
    }
  }

  const id = randomUUID();
  await query(
    `INSERT INTO message (id, connection_id, conversation_id, seal, external_id, at, origin, kind,
       text, text_truncated, author_name, author_number, media_bytes, media_state, media_reason,
       image_mime, image_bytes, image_width, image_height)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)
     ON CONFLICT DO NOTHING`,
    [
      id, locked.id, conversationId, locked.seal, message.externalId, at,
      message.fromMe ? 'phone' : 'received', message.kind, message.text, message.textTruncated,
      authorName, authorNumber, media.bytes, media.state, media.reason,
      file && image && 'mime' in image ? image.mime : null,
      file ? file.length : null,
      file && image && 'width' in image ? image.width : null,
      file && image && 'height' in image ? image.height : null,
    ],
  );
  if (file) await query('INSERT INTO image_file (message_id, data) VALUES ($1, $2)', [id, file]);
  if (chat.kind === 'direct') await react(query, locked, conversationId, id, message, now);
  return needsGroupName;
}

/**
 * Efeito da mensagem sobre o agente, na mesma transação da coleta (FR-007, FR-021, FR-022). Mensagem do
 * contato: o rascunho pendente fica obsoleto e, sendo texto (ou imagem com legenda), agenda a execução.
 * `fromMe` de origem celular (a resposta do próprio agente foi adotada antes, em `store`): a dona assumiu.
 */
async function react(
  query: Query,
  locked: Locked,
  conversationId: string,
  messageId: string,
  message: InboundMessage,
  now: Date,
): Promise<void> {
  if (message.fromMe) {
    // O aviso do envio ainda não confirmado da plataforma ou do agente é a mesma mensagem (a
    // confirmação a funde): a dona não assumiu nada.
    const own = await query(
      `SELECT 1 FROM message WHERE conversation_id = $1 AND origin IN ('platform', 'agent')
         AND send_state = 'sending' AND text = $2 AND id <> $3 LIMIT 1`,
      [conversationId, message.text, messageId],
    );
    if (own.rows.length === 0) await ownerTookOver(query, conversationId, now);
    return;
  }
  await obsoleteDrafts(query, conversationId, now, 'replaced');
  const caption = (message.text ?? '').trim() !== '';
  if (message.kind === 'text' || (message.kind === 'image' && caption)) {
    await scheduleTrigger(query, locked.id, locked.seal, conversationId, messageId, now);
  }
}
