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
