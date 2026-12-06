import { randomUUID } from 'node:crypto';
import { type InboxSettings, type InboxStore, CURRENT_ACCEPT_VERSION } from './inbox.js';
import { lockAccess, transaction, type Use } from './transaction.js';

export const inboxStore = (use: Use): InboxStore => ({
  settings: (accountId) =>
    use(async (query) => {
      const { rows } = await query(
        `SELECT accepted_version, collect_from, retention_days, sealed_at, link_state
         FROM connection WHERE account_id = $1`,
        [accountId],
      );
      const row = rows[0];
      if (!row) return undefined;
      const settings: InboxSettings = {
        acceptedVersion: row.accepted_version as number | null,
        collectFrom: row.collect_from as Date | null,
        retentionDays: row.retention_days as number,
        sealedAt: row.sealed_at as Date | null,
        linkState: row.link_state as InboxSettings['linkState'],
      };
      return settings;
    }),

  accept: (accountId, access, now) =>
    use((query) =>
      transaction(query, async () => {
        if (!(await lockAccess(query, access, now))) return false;
        await query(
          `INSERT INTO connection (id, account_id, accepted_version, accepted_at, collect_from)
           VALUES ($4, $1, $2, $3, $3)
           ON CONFLICT (account_id) DO UPDATE
             SET accepted_version = EXCLUDED.accepted_version, accepted_at = EXCLUDED.accepted_at,
               collect_from = EXCLUDED.collect_from
             WHERE connection.accepted_version IS DISTINCT FROM EXCLUDED.accepted_version`,
          [accountId, CURRENT_ACCEPT_VERSION, now, randomUUID()],
        );
        return true;
      }),
    ),

  setGroupName: (linkName, groupJid, name, now) =>
    use(async (query) => {
      await query(
        `UPDATE conversation SET group_name = $3, group_name_at = $4
         WHERE group_jid = $2 AND (connection_id, seal) IN
           (SELECT id, seal FROM connection WHERE link_name = $1)`,
        [linkName.replaceAll('\0', ' '), groupJid, name.replaceAll('\0', ' '), now],
      );
    }),
});
