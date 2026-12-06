// Leituras da caixa de entrada sobre o PostgreSQL real (pnpm test:storage). Somente dados sintéticos.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readContacts, readConversations, readImage, readMedia, readMessages } from '../src/storage/inbox-sql.js';
import type { InboundMessage } from '../src/storage/index.js';
import { direct, later, LINK, useInbox } from './inbox-harness.js';

const EVENT = 'messages.upsert';
const MINUTE = 60_000;
const DAY = 86_400_000;
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
const OTHER = `wa-${'b'.repeat(32)}`;
const PAGE = { limit: 50 };

describe('leituras sobre o PostgreSQL real', () => {
  const t = useInbox('inbox-read');
  type Storage = Awaited<ReturnType<typeof t.prepared>>;

  /** Guarda a mensagem como se tivesse chegado no horário bruto dela. */
  const put = async (storage: Storage, link: string, id: string, minutes: number, changes: Partial<InboundMessage> = {}) => {
    const at = later(minutes * MINUTE);
    const result = await storage.recordNotice(link, EVENT, false, direct(id, { rawAt: at, ...changes }), at);
    expect(result.stored).toBe(true);
  };
  const person = (number: string): Partial<InboundMessage> => ({ chat: { kind: 'direct', number, name: null } });
  const group = (author: string): Partial<InboundMessage> => ({
    chat: { kind: 'group', jid: '120363000000000000@g.us', authorNumber: author, authorName: 'SENTINELA-AUTOR' },
  });

  it('conversas da mais recente para a mais antiga, com a última mensagem', async () => {
    const storage = await t.prepared();
    const { owner } = await t.linked(storage);
    await put(storage, LINK, 'a1', 1);
    await put(storage, LINK, 'b1', 2, person('5511900000002'));
    await put(storage, LINK, 'a2', 3);
    await put(storage, LINK, 'g1', 4, group('5511900000003'));
    const now = later(10 * MINUTE);
    const { items, next } = await storage.inbox.conversations(owner.id, PAGE, now);
    expect(next).toBeNull();
    expect(items.map((item) => [item.kind, item.number])).toEqual([
      ['group', null],
      ['direct', '5511999990000'],
      ['direct', '5511900000002'],
    ]);
    expect(items[1]?.last).toEqual({ kind: 'text', text: 'texto a2', origin: 'received' });
    const first = await storage.inbox.conversations(owner.id, { limit: 1 }, now);
    expect(first.items).toHaveLength(1);
    const second = await storage.inbox.conversations(owner.id, { limit: 1, before: first.next! }, now);
    expect(second.items[0]?.number).toBe('5511999990000');
  });

  it('mensagens por horário, com cursor, mesmo quando chegam fora de ordem', async () => {
    const storage = await t.prepared();
    const { owner } = await t.linked(storage);
    await put(storage, LINK, 'm5', 5);
    await put(storage, LINK, 'm1', 1);
    await put(storage, LINK, 'm3', 3);
    const now = later(10 * MINUTE);
    const [conversation] = (await storage.inbox.conversations(owner.id, PAGE, now)).items;
    const first = await storage.inbox.messages(owner.id, conversation!.id, { limit: 2 }, now);
    expect(first?.items.map((item) => item.text)).toEqual(['texto m5', 'texto m3']);
    const rest = await storage.inbox.messages(owner.id, conversation!.id, { limit: 2, before: first!.next! }, now);
    expect(rest?.items.map((item) => item.text)).toEqual(['texto m1']);
    expect(rest?.next).toBeNull();
  });

  it('contatos só de conversa individual; mídias com filtro de tipo; imagem só por `image`', async () => {
    const storage = await t.prepared();
    const { owner } = await t.linked(storage);
    await put(storage, LINK, 'd1', 1);
    await put(storage, LINK, 'g1', 2, group('5511900000003'));
    await put(storage, LINK, 'i1', 3, {
      kind: 'image',
      text: 'legenda',
      image: { mime: 'image/jpeg', width: 3, height: 4, data: JPEG },
    });
    await put(storage, LINK, 'a1', 4, { kind: 'audio', text: null, mediaBytes: 90 });
    await put(storage, LINK, 'u1', 5, { kind: 'unsupported', text: null });
    const now = later(10 * MINUTE);
    const contacts = await storage.inbox.contacts(owner.id, PAGE, now);
    expect(contacts.items.map((item) => item.number)).toEqual(['5511999990000']);
    const all = await storage.inbox.media(owner.id, undefined, PAGE, now);
    expect(all.items.map((item) => item.kind)).toEqual(['audio', 'image']);
    const images = await storage.inbox.media(owner.id, 'image', PAGE, now);
    expect(images.items).toMatchObject([{ kind: 'image', caption: 'legenda', imageState: 'stored', bytes: JPEG.length }]);
    const file = await storage.inbox.image(owner.id, images.items[0]!.messageId, now);
    expect(file).toEqual({ mime: 'image/jpeg', data: JPEG });
    const [conversation] = (await storage.inbox.conversations(owner.id, PAGE, now)).items;
    const listed = await storage.inbox.messages(owner.id, conversation!.id, PAGE, now);
    expect(JSON.stringify(listed)).not.toContain('data');
    expect(await storage.inbox.image(owner.id, all.items[0]!.messageId, now)).toBeUndefined();
  });

  it('isolamento: o identificador de outra conta é o mesmo que ausente, em todas as leituras', async () => {
    const storage = await t.prepared();
    const ana = await t.linked(storage, { owner: 'sentinela.ana' });
    const bia = await t.linked(storage, { owner: 'sentinela.bia', name: OTHER });
    await put(storage, LINK, 'a1', 1, { kind: 'image', image: { mime: 'image/jpeg', width: 1, height: 1, data: JPEG } });
    await put(storage, OTHER, 'b1', 2);
    const now = later(10 * MINUTE);
    const conversation = (await storage.inbox.conversations(ana.owner.id, PAGE, now)).items[0]!.id;
    const photo = (await storage.inbox.media(ana.owner.id, 'image', PAGE, now)).items[0]!.messageId;
    expect(await storage.inbox.messages(bia.owner.id, conversation, PAGE, now)).toBeUndefined();
    expect(await storage.inbox.image(bia.owner.id, photo, now)).toBeUndefined();
    expect(await storage.inbox.messages(bia.owner.id, '3f2b8c1e-6a4d-4b7e-9c10-0a1b2c3d4e5f', PAGE, now)).toBeUndefined();
    for (const [owner, count] of [[ana.owner.id, 1], [bia.owner.id, 1]] as const) {
      expect((await storage.inbox.conversations(owner, PAGE, now)).items).toHaveLength(count);
      expect((await storage.inbox.contacts(owner, PAGE, now)).items).toHaveLength(count);
    }
    expect((await storage.inbox.media(bia.owner.id, undefined, PAGE, now)).items).toEqual([]);
  });

  it('o vencido é ilegível na hora, antes do apagamento físico', async () => {
    const storage = await t.prepared();
    const { owner } = await t.linked(storage);
    await put(storage, LINK, 'm1', 1, { kind: 'image', image: { mime: 'image/jpeg', width: 1, height: 1, data: JPEG } });
    const conversation = (await storage.inbox.conversations(owner.id, PAGE, later(2 * MINUTE))).items[0]!.id;
    const photo = (await storage.inbox.media(owner.id, 'image', PAGE, later(2 * MINUTE))).items[0]!.messageId;
    const expired = later(30 * DAY + 2 * MINUTE);
    expect((await storage.inbox.conversations(owner.id, PAGE, expired)).items).toEqual([]);
    expect(await storage.inbox.messages(owner.id, conversation, PAGE, expired)).toBeUndefined();
    expect((await storage.inbox.contacts(owner.id, PAGE, expired)).items).toEqual([]);
    expect((await storage.inbox.media(owner.id, undefined, PAGE, expired)).items).toEqual([]);
    expect(await storage.inbox.image(owner.id, photo, expired)).toBeUndefined();
    expect(await t.count('message')).toBe(1);
  });

  it('linha com `seal` diferente é invisível, mesmo pelo identificador conhecido', async () => {
    const storage = await t.prepared();
    const { owner } = await t.linked(storage);
    await put(storage, LINK, 'm1', 1, { kind: 'image', image: { mime: 'image/jpeg', width: 1, height: 1, data: JPEG } });
    const now = later(2 * MINUTE);
    const conversation = (await storage.inbox.conversations(owner.id, PAGE, now)).items[0]!.id;
    const photo = (await storage.inbox.media(owner.id, 'image', PAGE, now)).items[0]!.messageId;
    await t.admin().query('UPDATE connection SET seal = seal + 1');
    expect((await storage.inbox.conversations(owner.id, PAGE, now)).items).toEqual([]);
    expect(await storage.inbox.messages(owner.id, conversation, PAGE, now)).toBeUndefined();
    expect(await storage.inbox.image(owner.id, photo, now)).toBeUndefined();
    expect((await storage.inbox.media(owner.id, undefined, PAGE, now)).items).toEqual([]);
    expect((await storage.inbox.contacts(owner.id, PAGE, now)).items).toEqual([]);
  });

  it('a lista nunca lê `image_file`, no plano nem na fonte', async () => {
    const storage = await t.prepared();
    const { owner } = await t.linked(storage);
    await put(storage, LINK, 'm1', 1, { kind: 'image', image: { mime: 'image/jpeg', width: 1, height: 1, data: JPEG } });
    const now = later(2 * MINUTE);
    const conversation = (await storage.inbox.conversations(owner.id, PAGE, now)).items[0]!.id;
    const plans: string[] = [];
    // O mesmo texto das leituras, explicado em vez de executado.
    const explain = async (sql: string, values?: unknown[]) => {
      const plan = await t.admin().query(`EXPLAIN ${sql}`, values);
      plans.push(plan.rows.map((row) => row['QUERY PLAN']).join('\n'));
      return t.admin().query(sql, values);
    };
    await readConversations(explain, owner.id, PAGE, now);
    await readMessages(explain, owner.id, conversation, PAGE, now);
    await readContacts(explain, owner.id, PAGE, now);
    await readMedia(explain, owner.id, undefined, PAGE, now);
    expect(plans.length).toBeGreaterThanOrEqual(5);
    for (const plan of plans) expect(plan).not.toContain('image_file');
    const sources = readFileSync(join(import.meta.dirname, '../src/storage/inbox-sql.ts'), 'utf8');
    const reads = sources.slice(sources.indexOf('// ---- Leituras'));
    const lists = reads.slice(0, reads.indexOf('/** Único ponto'));
    expect(lists).not.toContain('image_file');
    await readImage(async (sql, values) => {
      expect(sql).toContain('image_file');
      return t.admin().query(sql, values);
    }, owner.id, '3f2b8c1e-6a4d-4b7e-9c10-0a1b2c3d4e5f', now);
  });

  it('leitura de `message` só em `inbox-*.ts`', () => {
    const root = join(import.meta.dirname, '../src');
    const files = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory() ? files(join(dir, entry.name)) : [join(dir, entry.name)],
      );
    const offenders = files(root).filter(
      (file) =>
        file.endsWith('.ts') &&
        !/inbox-[^/]*\.ts$/.test(file) &&
        /\b(FROM|JOIN)\s+message\b/i.test(readFileSync(file, 'utf8')),
    );
    expect(offenders).toEqual([]);
  });
});
