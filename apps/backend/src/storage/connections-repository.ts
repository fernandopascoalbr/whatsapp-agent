import { randomUUID } from 'node:crypto';
import type { ConnectionStore, Link } from './connections.js';
import { CURRENT_ACCEPT_VERSION } from './inbox.js';
import type { Query } from './migrations/index.js';
import { lockAccess, transaction, type Use } from './transaction.js';

/**
 * Trava consultiva de quem cria a conexão preservada ou entrega a sem dono: criação do
 * administrador e adoção não correm entre si. O número só precisa ser constante.
 */
export const lockPreserved = (query: Query) => query('SELECT pg_advisory_xact_lock(20040001)');

/** A conexão com a sessão preservada (`operator`), somente se não existe conexão alguma. */
export const insertPreserved = (query: Query, accountId: string | null) =>
  query(
    `INSERT INTO connection (id, account_id, link_name, link_state)
     SELECT $1::uuid, $2::uuid, 'operator', 'linked'
     WHERE NOT EXISTS (SELECT 1 FROM connection)`,
    [randomUUID(), accountId],
  );

export const connectionStore = (use: Use): ConnectionStore => ({
  findLink: (accountId) =>
    use(async (query) => {
      const { rows } = await query(
        `SELECT link_name AS name, link_state AS state FROM connection
         WHERE account_id = $1 AND link_name IS NOT NULL`,
        [accountId],
      );
      return rows[0] as unknown as Link | undefined;
    }),

  beginLink: (accountId, name, access, now, accept) =>
    use((query) =>
      transaction(query, async () => {
        if (!(await lockAccess(query, access, now))) return false;
        const accepted = accept === CURRENT_ACCEPT_VERSION;
        await query(
          `INSERT INTO connection (id, account_id, link_name, link_state, collect_from,
             accepted_version, accepted_at)
           VALUES ($1, $2, $3, 'creating', $4, $5, $6)
           ON CONFLICT (account_id) DO UPDATE
             SET link_name = EXCLUDED.link_name, link_state = EXCLUDED.link_state,
               collect_from = EXCLUDED.collect_from,
               accepted_version = COALESCE(EXCLUDED.accepted_version, connection.accepted_version),
               accepted_at = CASE WHEN EXCLUDED.accepted_version IS NULL
                 THEN connection.accepted_at ELSE EXCLUDED.accepted_at END`,
          accepted
            ? [randomUUID(), accountId, name, now, accept, now]
            : [randomUUID(), accountId, name, now, null, null],
        );
        return true;
      }),
    ),

  beginEnding: (accountId, name, access, now) =>
    use((query) =>
      transaction(query, async () => {
        if (!(await lockAccess(query, access, now))) return false;
        const { rows } = await query(
          `UPDATE connection SET link_state = 'ending'
           WHERE account_id = $1 AND link_name = $2 RETURNING id`,
          [accountId, name],
        );
        return rows.length > 0;
      }),
    ),

  confirmLink: (name) =>
    use(async (query) => {
      await query(
        "UPDATE connection SET link_state = 'linked' WHERE link_name = $1 AND link_state = 'creating'",
        [name],
      );
    }),

  clearLink: (name) =>
    use(async (query) => {
      await query(
        'UPDATE connection SET link_name = NULL, link_state = NULL WHERE link_name = $1',
        [name],
      );
    }),

  links: () =>
    use(async (query) => {
      const { rows } = await query(
        'SELECT link_name AS name, link_state AS state FROM connection',
      );
      const links = rows.filter((row) => row.name !== null) as unknown as Link[];
      return { anyConnection: rows.length > 0, links };
    }),

  adoptPreserved: () =>
    use((query) =>
      transaction(query, async () => {
        await lockPreserved(query);
        await insertPreserved(query, null);
      }),
    ),
});
