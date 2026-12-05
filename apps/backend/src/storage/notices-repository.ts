import type { Query } from './migrations/index.js';
import type { Notices, NoticeType } from './storage.js';

export async function readNotices(query: Query): Promise<Notices> {
  const { rows } = await query('SELECT type, count, last_received_at FROM notice ORDER BY type');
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
 * nunca é enviada, e o resultado só é incerto depois do `COMMIT`.
 */
export async function recordNotice(query: Query, type: NoticeType, at: string): Promise<void> {
  await query('BEGIN');
  await query(
    `INSERT INTO notice (type, count, last_received_at) VALUES ($1, 1, $2)
     ON CONFLICT (type) DO UPDATE SET count = notice.count + 1,
       last_received_at = GREATEST(notice.last_received_at, EXCLUDED.last_received_at)`,
    [type, at],
  );
  await query('COMMIT');
}
