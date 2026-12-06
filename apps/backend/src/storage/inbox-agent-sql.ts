/** Leituras de `message`, `conversation` e `contact` que o agente precisa (instantâneo de FR-005). */
import type { Query } from './migrations/index.js';

export interface TriggerFacts {
  conversationId: string;
  conversationKind: 'direct' | 'group';
  /** Número do contato; grupos não têm. */
  number: string | null;
  at: Date;
  kind: string;
  text: string | null;
  origin: string;
}

export async function triggerFacts(query: Query, messageId: string): Promise<TriggerFacts | undefined> {
  const { rows } = await query(
    `SELECT m.conversation_id, m.at, m.kind, m.text, m.origin, cv.kind AS conversation_kind, ct.number
     FROM message m JOIN conversation cv ON cv.id = m.conversation_id
       LEFT JOIN contact ct ON ct.id = cv.contact_id
     WHERE m.id = $1`,
    [messageId],
  );
  const row = rows[0];
  if (!row) return undefined;
  return {
    conversationId: row.conversation_id as string,
    conversationKind: row.conversation_kind as 'direct' | 'group',
    number: (row.number as string | null) ?? null,
    at: row.at as Date,
    kind: row.kind as string,
    text: (row.text as string | null) ?? null,
    origin: row.origin as string,
  };
}

/** Chaves de envio das mensagens da dona (qualquer origem, menos o contato) depois do gatilho. */
export async function ownerMessagesAfter(
  query: Query,
  conversationId: string,
  after: Date,
): Promise<{ sendKey: string | null }[]> {
  const { rows } = await query(
    `SELECT send_key FROM message
     WHERE conversation_id = $1 AND origin <> 'received' AND at > $2`,
    [conversationId, after],
  );
  return rows.map((row) => ({ sendKey: (row.send_key as string | null) ?? null }));
}

/** Execuções vencidas, travadas com `SKIP LOCKED`, e a hora do gatilho de cada uma. */
export async function lockDueRuns(
  query: Query,
  now: Date,
  limit: number,
): Promise<{ id: string; triggerAt: Date }[]> {
  const { rows } = await query(
    `SELECT r.id, m.at FROM agent_run r JOIN message m ON m.id = r.trigger_message_id
     WHERE r.state = 'waiting' AND r.due_at <= $1 ORDER BY r.due_at LIMIT $2
     FOR UPDATE OF r SKIP LOCKED`,
    [now, limit],
  );
  return rows.map((row) => ({ id: row.id as string, triggerAt: row.at as Date }));
}

/**
 * Contato de conversa individual do selo vigente da conta (e dentro do prazo): conexão e número.
 * Grupo, contato de outra conta, selado ou vencido: `undefined`.
 */
export async function directContact(
  query: Query,
  accountId: string,
  contactId: string,
  now: Date,
): Promise<{ connectionId: string; number: string } | undefined> {
  const { rows } = await query(
    `SELECT c.id, ct.number
     FROM connection c
     JOIN conversation cv ON cv.connection_id = c.id AND cv.seal = c.seal AND cv.kind = 'direct'
     JOIN contact ct ON ct.id = cv.contact_id
     WHERE c.account_id = $1 AND ct.id = $2
       AND cv.last_at > $3::timestamptz - c.retention_days * interval '1 day'
     LIMIT 1`,
    [accountId, contactId, now],
  );
  const row = rows[0];
  return row ? { connectionId: row.id as string, number: row.number as string } : undefined;
}

/** Mensagem do contexto enviado ao provedor (FR-008). */
export interface ContextRow {
  at: Date;
  origin: string;
  kind: string;
  text: string | null;
}

const WINDOW_MS = 24 * 60 * 60_000;

/**
 * Gatilho e mensagens da mesma conversa nas 24 h anteriores a ele (até 50, as mais novas). Mensagem da dona
 * que não saiu (`sending`, `failed`, `unconfirmed`) não entra. Selo ou conversa mudados: `undefined`.
 */
export async function contextMessages(
  query: Query,
  triggerMessageId: string,
): Promise<{ trigger: ContextRow; history: ContextRow[] } | undefined> {
  const found = await query(
    `SELECT m.conversation_id, m.at, m.origin, m.kind, m.text
     FROM message m JOIN conversation cv ON cv.id = m.conversation_id AND cv.seal = m.seal
     WHERE m.id = $1`,
    [triggerMessageId],
  );
  const head = found.rows[0];
  if (!head) return undefined;
  const at = head.at as Date;
  const { rows } = await query(
    `SELECT m.at, m.origin, m.kind, m.text FROM message m
     JOIN conversation cv ON cv.id = m.conversation_id AND cv.seal = m.seal
     WHERE m.conversation_id = $1 AND m.id <> $2 AND m.at < $3 AND m.at >= $4
       AND (m.origin = 'received' OR m.send_state IS NULL OR m.send_state = 'sent')
     ORDER BY m.at DESC, m.id DESC LIMIT 50`,
    [head.conversation_id, triggerMessageId, at, new Date(at.getTime() - WINDOW_MS)],
  );
  const row = (r: Record<string, unknown>): ContextRow => ({
    at: r.at as Date,
    origin: r.origin as string,
    kind: r.kind as string,
    text: (r.text as string | null) ?? null,
  });
  return { trigger: row(head), history: rows.map(row) };
}
