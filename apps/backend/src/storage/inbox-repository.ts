import { randomUUID } from 'node:crypto';
import { type InboxSettings, type InboxStore, CURRENT_ACCEPT_VERSION } from './inbox.js';
import { sendStore } from './inbox-send-repository.js';
import { contextMessages } from './inbox-agent-sql.js';
import { purgeBatch, purgeExpired } from './inbox-purge.js';
import { readContacts, readConversations, readImage, readMedia, readMessages } from './inbox-sql.js';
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

  setRetention: (accountId, days, access, now) =>
    use((query) =>
      transaction(query, async () => {
        if (!(await lockAccess(query, access, now))) return false;
        const { rows } = await query(
          'SELECT id, retention_days FROM connection WHERE account_id = $1 FOR UPDATE',
          [accountId],
        );
        const current = rows[0];
        // O que venceu pelo prazo anterior não volta com o aumento.
        if (current && days > (current.retention_days as number)) {
          await purgeExpired(query, current.id as string, current.retention_days as number, now);
        }
        await query(
          `INSERT INTO connection (id, account_id, retention_days) VALUES ($3, $1, $2)
           ON CONFLICT (account_id) DO UPDATE SET retention_days = EXCLUDED.retention_days`,
          [accountId, days, randomUUID()],
        );
        return true;
      }),
    ),

  erase: (accountId, access, now) =>
    use((query) =>
      transaction(query, async () => {
        if (!(await lockAccess(query, access, now))) return false;
        await query('SELECT 1 FROM connection WHERE account_id = $1 FOR UPDATE', [accountId]);
        // "Apagar tudo" leva as marcas de contato manual; rascunhos e registros caem com as mensagens.
        await query('DELETE FROM contact_mark WHERE connection_id IN (SELECT id FROM connection WHERE account_id = $1)', [
          accountId,
        ]);
        await query(
          'UPDATE connection SET seal = seal + 1, erase_seal = seal + 1 WHERE account_id = $1',
          [accountId],
        );
        return true;
      }),
    ),

  conversations: (accountId, page, now) => use((query) => readConversations(query, accountId, page, now)),
  messages: (accountId, conversationId, page, now) =>
    use((query) => readMessages(query, accountId, conversationId, page, now)),
  contacts: (accountId, page, now, manualOnly) =>
    use((query) => readContacts(query, accountId, page, now, manualOnly === true)),
  media: (accountId, kind, page, now) => use((query) => readMedia(query, accountId, kind, page, now)),
  image: (accountId, messageId, now) => use((query) => readImage(query, accountId, messageId, now)),

  contextMessages: (triggerMessageId) => use((query) => contextMessages(query, triggerMessageId)),

  ...sendStore(use),

  purge: async (now) => {
    const ids = await use(async (query) => (await query('SELECT id FROM connection')).rows);
    let work = 0;
    for (const { id } of ids) {
      work += await use((query) => transaction(query, () => purgeBatch(query, id as string, now)));
    }
    return work;
  },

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
