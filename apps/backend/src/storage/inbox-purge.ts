/** Descarte do conteúdo vencido ou apagado (research R12). Cada passo é uma transação por conexão. */
import type { Query } from './migrations/index.js';

export const BATCH = 1000;
const DAY = 86_400_000;
const SEND_KEY_MS = DAY;
/** Uma linha `sending` que passou disso foi esquecida por um reinício do processo. */
const SENDING_MS = 10 * 60_000;

/**
 * Um lote da conexão, com a linha dela travada (quem coleta espera e a conversa em uso não é apagada).
 * Faz o primeiro passo que muda algo: mensagens vencidas, de selo apagado, chaves e envios esquecidos,
 * depois conversas sem mensagem e contatos sem conversa. Devolve as linhas mudadas.
 */
export async function purgeBatch(query: Query, connectionId: string, now: Date): Promise<number> {
  const locked = await query('SELECT retention_days, erase_seal FROM connection WHERE id = $1 FOR UPDATE', [
    connectionId,
  ]);
  const row = locked.rows[0];
  if (!row) return 0;
  const cutoff = new Date(now.getTime() - (row.retention_days as number) * DAY);
  const steps: [string, unknown[]][] = [
    [
      `DELETE FROM message WHERE id IN
         (SELECT id FROM message WHERE connection_id = $1 AND at <= $2 LIMIT ${BATCH})`,
      [connectionId, cutoff],
    ],
    [
      `DELETE FROM message WHERE id IN
         (SELECT id FROM message WHERE connection_id = $1 AND seal < $2 LIMIT ${BATCH})`,
      [connectionId, row.erase_seal],
    ],
    [
      `UPDATE message SET send_key = NULL, send_key_at = NULL WHERE id IN
         (SELECT id FROM message WHERE connection_id = $1 AND send_key IS NOT NULL AND send_key_at <= $2
          LIMIT ${BATCH})`,
      [connectionId, new Date(now.getTime() - SEND_KEY_MS)],
    ],
    [
      `UPDATE message SET send_state = 'unconfirmed' WHERE id IN
         (SELECT id FROM message WHERE connection_id = $1 AND send_state = 'sending' AND at <= $2
          LIMIT ${BATCH})`,
      [connectionId, new Date(now.getTime() - SENDING_MS)],
    ],
    [
      `DELETE FROM conversation WHERE id IN
         (SELECT cv.id FROM conversation cv WHERE cv.connection_id = $1
            AND NOT EXISTS (SELECT 1 FROM message m WHERE m.conversation_id = cv.id) LIMIT ${BATCH})`,
      [connectionId],
    ],
    [
      `DELETE FROM contact WHERE id IN
         (SELECT ct.id FROM contact ct WHERE ct.connection_id = $1
            AND NOT EXISTS (SELECT 1 FROM conversation cv WHERE cv.contact_id = ct.id) LIMIT ${BATCH})`,
      [connectionId],
    ],
    // Marca de contato manual (006, R7): sai quando nenhum contato do número resta na conexão.
    [
      `DELETE FROM contact_mark k WHERE k.connection_id = $1
         AND NOT EXISTS (SELECT 1 FROM contact ct WHERE ct.connection_id = k.connection_id AND ct.number = k.number)`,
      [connectionId],
    ],
  ];
  for (const [sql, values] of steps) {
    const changed = (await query(sql, values)).rowCount ?? 0;
    // Um lote por transação: o resto fica para o passo seguinte.
    if (changed > 0) return changed;
  }
  return 0;
}

/** Mensagens vencidas pelo prazo `days` dessa conexão, de uma vez (usado ao aumentar a retenção). */
export async function purgeExpired(query: Query, connectionId: string, days: number, now: Date): Promise<void> {
  const cutoff = new Date(now.getTime() - days * DAY);
  let deleted = BATCH;
  while (deleted >= BATCH) {
    deleted =
      (
        await query(
          `DELETE FROM message WHERE id IN
             (SELECT id FROM message WHERE connection_id = $1 AND at <= $2 LIMIT ${BATCH})`,
          [connectionId, cutoff],
        )
      ).rowCount ?? 0;
  }
  // Sem mensagem, a conversa não pode continuar listada.
  await query(
    `DELETE FROM conversation cv WHERE cv.connection_id = $1
       AND NOT EXISTS (SELECT 1 FROM message m WHERE m.conversation_id = cv.id)`,
    [connectionId],
  );
  await query(
    `DELETE FROM contact ct WHERE ct.connection_id = $1
       AND NOT EXISTS (SELECT 1 FROM conversation cv WHERE cv.contact_id = ct.id)`,
    [connectionId],
  );
  await query(
    `DELETE FROM contact_mark k WHERE k.connection_id = $1
       AND NOT EXISTS (SELECT 1 FROM contact ct WHERE ct.connection_id = k.connection_id AND ct.number = k.number)`,
    [connectionId],
  );
}
