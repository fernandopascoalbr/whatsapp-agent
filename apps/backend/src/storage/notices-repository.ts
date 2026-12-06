import type { Query } from './migrations/index.js';
import type { Notices, NoticeType } from './storage.js';

export async function readNotices(query: Query, accountId: string): Promise<Notices> {
  const { rows } = await query(
    `SELECT notice.type, notice.count, notice.last_received_at FROM notice
     JOIN connection ON connection.id = notice.connection_id
     WHERE connection.account_id = $1 ORDER BY notice.type`,
    [accountId],
  );
  const notices: Notices = { total: 0, lastReceivedAt: null, types: {} };
  for (const row of rows) {
    // `bigint` chega como texto.
    const count = Number(row.count);
    const lastReceivedAt = new Date(row.last_received_at as Date).toISOString();
    notices.types[row.type as NoticeType] = { count, lastReceivedAt };
    notices.total += count;
    if (notices.lastReceivedAt === null || lastReceivedAt > notices.lastReceivedAt) {
      notices.lastReceivedAt = lastReceivedAt;
    }
  }
  return notices;
}

/**
 * Soma atômica em transação explícita, uma instrução de cada vez: sem resposta do banco a gravação
 * nunca é enviada, e o resultado só é incerto depois do `COMMIT`. A conferência do vínculo e a soma
 * são a mesma instrução, com a conexão travada: não há janela entre as duas.
 */
export async function recordNotice(
  query: Query,
  linkName: string,
  type: NoticeType,
  pending: boolean,
  at: string,
): Promise<boolean> {
  await query('BEGIN');
  const { rows } = await query(
    `INSERT INTO notice (connection_id, type, count, last_received_at)
     SELECT id, $2::text, 1, $3::timestamptz FROM connection
     WHERE link_name = $1 AND (link_state <> 'creating' OR $4::boolean) FOR SHARE
     ON CONFLICT (connection_id, type) DO UPDATE SET count = notice.count + 1,
       last_received_at = GREATEST(notice.last_received_at, EXCLUDED.last_received_at)
     RETURNING type`,
    // O caractere nulo, que o banco recusa, não existe em nome algum.
    [linkName.replaceAll('\0', ' '), type, at, pending],
  );
  await query('COMMIT');
  return rows.length > 0;
}
