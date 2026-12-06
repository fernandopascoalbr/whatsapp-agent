/** Resposta manual (research R8): linha `sending`, confirmação, falha. Leituras de mensagem ficam em inbox-sql. */
import { randomUUID } from 'node:crypto';
import { ownerTookOver } from './agent-sql.js';
import type { InboxStore } from './inbox.js';
import { itemById, sendByKey } from './inbox-sql.js';
import { transaction, type Use } from './transaction.js';

const DAY = 86_400_000;

export const sendStore = (use: Use): Pick<InboxStore, 'beginSend' | 'finishSend' | 'failSend'> => ({
  beginSend: (input) =>
    use((query) =>
      transaction(query, async () => {
        const { rows } = await query(
          `SELECT id, seal, link_name, link_state, retention_days FROM connection
           WHERE account_id = $1 FOR UPDATE`,
          [input.accountId],
        );
        const c = rows[0];
        if (!c || c.link_state !== 'linked' || c.link_name !== input.linkName) {
          return { outcome: 'not_connected' };
        }
        const connectionId = c.id as string;
        const seal = c.seal as number;
        const cutoff = new Date(input.now.getTime() - (c.retention_days as number) * DAY);
        const thread = await query(
          `SELECT cv.kind, ct.number FROM conversation cv LEFT JOIN contact ct ON ct.id = cv.contact_id
           WHERE cv.id = $1 AND cv.connection_id = $2 AND cv.seal = $3 AND cv.last_at > $4`,
          [input.conversationId, connectionId, seal, cutoff],
        );
        if (thread.rows.length === 0) return { outcome: 'absent' };
        if (thread.rows[0]?.kind !== 'direct') return { outcome: 'read_only' };
        const number = thread.rows[0].number as string;

        const existing = await sendByKey(query, connectionId, seal, input.key);
        if (existing) {
          if (existing.item.text !== input.text || existing.conversationId !== input.conversationId) {
            return { outcome: 'key_reused' };
          }
          if (existing.item.send?.state !== 'failed') return { outcome: 'existing', item: existing.item };
          // Uma `failed` reenvia uma vez: quem a reabre primeiro vence, a trava da conexão ordena.
          const reopened = await query(
            `UPDATE message SET send_state = 'sending', send_error = NULL, at = $2
             WHERE id = $1 AND send_state = 'failed'`,
            [existing.item.id, input.now],
          );
          const item = await itemById(query, existing.item.id);
          if (!item) return { outcome: 'absent' };
          if ((reopened.rowCount ?? 0) === 0) return { outcome: 'existing', item };
          await query('UPDATE conversation SET last_at = GREATEST(last_at, $2) WHERE id = $1', [
            input.conversationId,
            input.now,
          ]);
          return { outcome: 'started', id: item.id, number, item };
        }

        if (!input.allow()) return { outcome: 'limited' };
        const id = randomUUID();
        await query(
          `INSERT INTO message (id, connection_id, conversation_id, seal, at, origin, kind, text,
             send_state, send_key, send_key_at)
           VALUES ($1, $2, $3, $4, $5, $8, 'text', $6, 'sending', $7, $5)`,
          [id, connectionId, input.conversationId, seal, input.now, input.text, input.key, input.origin ?? 'platform'],
        );
        // Envio manual (chave que não é de execução): o rascunho pendente fica obsoleto e a execução
        // `waiting` é cancelada (FR-022). A aprovação, com a chave da execução, não mexe em nada.
        const run = await query('SELECT 1 FROM agent_run WHERE id::text = $1', [input.key]);
        if (run.rows.length === 0) await ownerTookOver(query, input.conversationId, input.now);
        await query('UPDATE conversation SET last_at = GREATEST(last_at, $2) WHERE id = $1', [
          input.conversationId,
          input.now,
        ]);
        const item = await itemById(query, id);
        return item ? { outcome: 'started', id, number, item } : { outcome: 'absent' };
      }),
    ),

  finishSend: ({ id, linkName, externalId }) =>
    use((query) =>
      transaction(query, async () => {
        const owner = await query('SELECT connection_id FROM message WHERE id = $1', [id]);
        const connectionId = owner.rows[0]?.connection_id as string | undefined;
        if (!connectionId) return 'dropped';
        // Mesma ordem de travas da coleta: a conexão, depois a mensagem.
        const locked = await query('SELECT seal, link_name FROM connection WHERE id = $1 FOR UPDATE', [
          connectionId,
        ]);
        const mine = await query('SELECT seal FROM message WHERE id = $1 FOR UPDATE', [id]);
        const c = locked.rows[0];
        if (!c || mine.rows.length === 0) return 'dropped';
        if (mine.rows[0]?.seal !== c.seal || c.link_name !== linkName) {
          // Caixa selada ou vínculo posterior: a linha não fica.
          await query('DELETE FROM message WHERE id = $1', [id]);
          return 'dropped';
        }
        // O aviso `fromMe` que chegou antes da confirmação é a mesma mensagem: resulta uma só linha.
        await query(
          `DELETE FROM message WHERE connection_id = $1 AND seal = $2 AND external_id = $3
             AND origin = 'phone' AND id <> $4`,
          [connectionId, c.seal, externalId, id],
        );
        await query(
          `UPDATE message SET external_id = $2, send_state = 'sent', send_error = NULL
           WHERE id = $1 AND send_state IN ('sending', 'unconfirmed')`,
          [id, externalId],
        );
        return 'sent';
      }),
    ),

  failSend: (messageId, state, error) =>
    use(async (query) => {
      await query(
        `UPDATE message SET send_state = $2, send_error = $3 WHERE id = $1 AND send_state = 'sending'`,
        [messageId, state, error],
      );
    }),
});
