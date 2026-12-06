// Escala da caixa de entrada (SC-010): 50.000 mensagens e 200 imagens de 100 KB de uma conexão.
// Roda no pnpm test:storage. Dados sintéticos, inseridos por SQL em lote, fora da coleta.
import { describe, expect, it } from 'vitest';
import { readConversations, readMessages } from '../src/storage/inbox-sql.js';
import { later, NOW, useInbox } from './inbox-harness.js';

const CONVERSATIONS = 500;
const MESSAGES = 50_000;
const IMAGES = 200;
const LIMIT_MS = 2000;

describe('escala sobre o PostgreSQL real', () => {
  const t = useInbox('inbox-scale');

  it('primeira página de conversas e de mensagens da maior conversa em até 2 s', async () => {
    const storage = await t.prepared();
    const { owner } = await t.linked(storage);
    const sql = (text: string) => t.admin().query(text);
    await sql(`
      INSERT INTO contact (id, connection_id, seal, number, name, created_at)
      SELECT gen_random_uuid(), c.id, c.seal, '55119' || lpad(n::text, 8, '0'), NULL, now()
      FROM connection c, generate_series(1, ${CONVERSATIONS}) n`);
    await sql(`
      INSERT INTO conversation (id, connection_id, seal, kind, contact_id, last_at)
      SELECT gen_random_uuid(), connection_id, seal, 'direct', id, '${NOW.toISOString()}'::timestamptz
      FROM contact`);
    // A primeira conversa recebe a maior parte; as demais dividem o resto.
    await sql(`
      WITH ranked AS (
        SELECT id, row_number() OVER (ORDER BY id) AS r FROM conversation)
      INSERT INTO message (id, connection_id, conversation_id, seal, external_id, at, origin, kind, text)
      SELECT gen_random_uuid(), cv.connection_id, cv.id, cv.seal, 'e' || n,
        '${NOW.toISOString()}'::timestamptz + n * interval '1 second', 'received', 'text', 'texto ' || n
      FROM generate_series(1, ${MESSAGES}) n
      JOIN ranked r ON r.r = CASE WHEN n <= ${MESSAGES / 2} THEN 1 ELSE 2 + (n % ${CONVERSATIONS - 1}) END
      JOIN conversation cv ON cv.id = r.id`);
    await sql(`
      UPDATE conversation cv SET last_at = m.last FROM
        (SELECT conversation_id, max(at) AS last FROM message GROUP BY conversation_id) m
      WHERE m.conversation_id = cv.id`);
    await sql(`
      WITH picked AS (
        SELECT id, row_number() OVER () AS r FROM message WHERE kind = 'text' LIMIT ${IMAGES})
      UPDATE message m SET kind = 'image', media_state = 'stored', image_mime = 'image/jpeg',
        image_bytes = 102400, image_width = 10, image_height = 10, media_bytes = 102400
      FROM picked WHERE picked.id = m.id`);
    await sql(`
      INSERT INTO image_file (message_id, data)
      SELECT id, decode(repeat('ab', 102400), 'hex') FROM message WHERE kind = 'image'`);
    await sql('ANALYZE');
    expect(await t.count('message')).toBe(MESSAGES);
    expect(await t.count('image_file')).toBe(IMAGES);

    const now = later(MESSAGES * 1000 + 60_000);
    const timed = async <T>(work: () => Promise<T>) => {
      const started = performance.now();
      const result = await work();
      return { result, ms: performance.now() - started };
    };
    // Descarta a primeira chamada (aquece o plano) antes de medir.
    await storage.inbox.conversations(owner.id, { limit: 50 }, now);
    const conversations = await timed(() => storage.inbox.conversations(owner.id, { limit: 50 }, now));
    expect(conversations.result.items).toHaveLength(50);
    expect(conversations.ms).toBeLessThan(LIMIT_MS);
    const biggest = (
      await t.rows('SELECT conversation_id FROM message GROUP BY conversation_id ORDER BY count(*) DESC LIMIT 1')
    )[0]?.conversation_id as string;
    const messages = await timed(() => storage.inbox.messages(owner.id, biggest, { limit: 50 }, now));
    expect(messages.result?.items).toHaveLength(50);
    expect(messages.ms).toBeLessThan(LIMIT_MS);

    // O plano da lista não varre `message` em sequência nem toca `image_file`.
    const plans: string[] = [];
    const explain = async (text: string, values?: unknown[]) => {
      const plan = await t.admin().query(`EXPLAIN ${text}`, values);
      plans.push(plan.rows.map((row) => row['QUERY PLAN']).join('\n'));
      return t.admin().query(text, values);
    };
    await readConversations(explain, owner.id, { limit: 50 }, now);
    await readMessages(explain, owner.id, biggest, { limit: 50 }, now);
    for (const plan of plans) {
      expect(plan).not.toMatch(/Seq Scan on message/);
      expect(plan).not.toContain('image_file');
    }
  });
});
