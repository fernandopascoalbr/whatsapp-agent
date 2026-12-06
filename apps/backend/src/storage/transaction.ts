import type { Query } from './migrations/index.js';

/** Executa um trabalho com o armazenamento preparado, dentro do prazo. */
export type Use = <T>(work: (query: Query) => Promise<T>) => Promise<T>;

/** Falhando no meio, a conexão é destruída e o banco desfaz a transação. */
export async function transaction<T>(query: Query, work: () => Promise<T>): Promise<T> {
  await query('BEGIN');
  const result = await work();
  await query('COMMIT');
  return result;
}

/**
 * Condição de acesso: o hash existe, não expirou em `now` e é de conta ativa. Trava até o fim da
 * transação, primeiro a conta e depois o acesso, a mesma ordem de quem desativa ou redefine: uma
 * mudança em curso é esperada e reavaliada.
 */
export async function lockAccess(query: Query, token: Buffer, now: Date): Promise<boolean> {
  const account = await query(
    `SELECT 1 FROM account
     WHERE id = (SELECT account_id FROM access WHERE token_hash = $1) AND active FOR SHARE`,
    [token],
  );
  if (account.rows.length === 0) return false;
  const access = await query(
    'SELECT 1 FROM access WHERE token_hash = $1 AND expires_at > $2 FOR SHARE',
    [token, now],
  );
  return access.rows.length > 0;
}
