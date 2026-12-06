// Coleta da caixa de entrada sobre o PostgreSQL real (pnpm test:storage). Somente dados sintéticos.
import { describe, expect, it } from 'vitest';
import { IMAGE_QUOTA_BYTES, StorageUnavailableError } from '../src/storage/index.js';
import { direct, later, LINK, NOW, Pauses, useInbox, HOUR } from './inbox-harness.js';

const EVENT = 'messages.upsert';

describe('coleta sobre o PostgreSQL real', () => {
  const t = useInbox('inbox-collect');

  const totals = async (storage: Awaited<ReturnType<typeof t.prepared>>, owner: string) =>
    (await storage.readNotices(owner)).total;

  describe('quando só conta', () => {
    it('sem aceite', async () => {
      const storage = await t.prepared();
      const { owner } = await t.linked(storage, { accept: false });
      const result = await storage.recordNotice(LINK, EVENT, false, direct('m1'), NOW);
      expect(result).toEqual({ counted: true, stored: false });
      expect(await t.count('message')).toBe(0);
      expect(await totals(storage, owner.id)).toBe(1);
    });

    it('com aceite de versão antiga', async () => {
      const storage = await t.prepared();
      const { owner } = await t.linked(storage);
      await t.admin().query('UPDATE connection SET accepted_version = 0');
      expect((await storage.recordNotice(LINK, EVENT, false, direct('m1'), NOW)).stored).toBe(false);
      expect(await t.count('message')).toBe(0);
      expect(await totals(storage, owner.id)).toBe(1);
    });

    it('com o vínculo em `ending`', async () => {
      const storage = await t.prepared();
      const { owner, access, name } = await t.linked(storage);
      await storage.connections.beginEnding(owner.id, name, access, NOW);
      expect(await storage.recordNotice(LINK, EVENT, false, direct('m1'), NOW)).toEqual({
        counted: true,
        stored: false,
      });
      expect(await t.count('message')).toBe(0);
    });

    it('com o vínculo em `creating` ainda pendente', async () => {
      const storage = await t.prepared();
      const { owner, access } = await t.linked(storage);
      const other = `wa-${'b'.repeat(32)}`;
      await storage.connections.beginLink(owner.id, other, access, NOW, 1);
      expect(await storage.recordNotice(other, EVENT, true, direct('m1'), NOW)).toEqual({
        counted: true,
        stored: false,
      });
      expect(await t.count('message')).toBe(0);
    });

    it('com `operator` sem dono', async () => {
      const storage = await t.prepared();
      await storage.connections.adoptPreserved();
      expect(await storage.recordNotice('operator', EVENT, false, direct('m1'), NOW)).toEqual({
        counted: true,
        stored: false,
      });
      expect(await t.count('message')).toBe(0);
    });

    it('com a conta desativada; reativada, só guarda o posterior à reativação (US2.7)', async () => {
      const storage = await t.prepared();
      const { owner } = await t.linked(storage);
      await storage.accounts.setActive(owner.id, false, later(HOUR));
      expect((await storage.recordNotice(LINK, EVENT, false, direct('m1'), later(HOUR))).stored).toBe(false);
      await storage.accounts.setActive(owner.id, true, later(2 * HOUR));
      const before = direct('m2', { rawAt: later(HOUR + 60_000) });
      expect((await storage.recordNotice(LINK, EVENT, false, before, later(3 * HOUR))).stored).toBe(false);
      const after = direct('m3', { rawAt: later(2 * HOUR + 1) });
      expect((await storage.recordNotice(LINK, EVENT, false, after, later(3 * HOUR))).stored).toBe(true);
      expect(await t.count('message')).toBe(1);
      expect(await totals(storage, owner.id)).toBe(3);
    });

    it('com horário bruto anterior ao início da coleta', async () => {
      const storage = await t.prepared();
      await t.linked(storage);
      const old = direct('m1', { rawAt: new Date(NOW.getTime() - 1) });
      expect((await storage.recordNotice(LINK, EVENT, false, old, NOW)).stored).toBe(false);
      expect(await t.count('message')).toBe(0);
    });
  });

  describe('com a coleta ativa', () => {
    it('guarda contato, conversa e mensagem; repetição não duplica nem reconta', async () => {
      const storage = await t.prepared();
      const { owner } = await t.linked(storage);
      const first = await storage.recordNotice(LINK, EVENT, false, direct('m1'), later(120_000));
      expect(first).toEqual({ counted: true, stored: true });
      const again = await storage.recordNotice(LINK, EVENT, false, direct('m1'), later(180_000));
      expect(again).toEqual({ counted: false, stored: false, repeated: true });
      expect(await totals(storage, owner.id)).toBe(1);
      expect([await t.count('contact'), await t.count('conversation'), await t.count('message')]).toEqual([1, 1, 1]);
      const [row] = await t.rows('SELECT origin, kind, text, at FROM message');
      expect(row).toEqual({ origin: 'received', kind: 'text', text: 'texto m1', at: later(60_000) });
    });

    it('mensagem do próprio celular tem origem `phone`', async () => {
      const storage = await t.prepared();
      await t.linked(storage);
      await storage.recordNotice(LINK, EVENT, false, direct('m1', { fromMe: true }), later(120_000));
      expect((await t.rows('SELECT origin FROM message'))[0]?.origin).toBe('phone');
    });

    it('`at` é o menor entre o horário bruto e a chegada', async () => {
      const storage = await t.prepared();
      await t.linked(storage);
      await storage.recordNotice(LINK, EVENT, false, direct('m1', { rawAt: later(10 * HOUR) }), later(HOUR));
      await storage.recordNotice(LINK, EVENT, false, direct('m2', { rawAt: later(60_000) }), later(HOUR));
      expect((await t.rows('SELECT external_id, at FROM message ORDER BY external_id')).map((r) => r.at)).toEqual([
        later(HOUR),
        later(60_000),
      ]);
    });

    it('duas simultâneas do mesmo contato novo: um contato e uma conversa', async () => {
      const storage = await t.prepared();
      await t.linked(storage);
      const results = await Promise.all(
        Array.from({ length: 6 }, (_, i) => storage.recordNotice(LINK, EVENT, false, direct(`m${i}`), later(120_000))),
      );
      expect(results.every((r) => r.stored)).toBe(true);
      expect([await t.count('contact'), await t.count('conversation'), await t.count('message')]).toEqual([1, 1, 6]);
    });

    it('grupo: sem contato, com autor; o nome é pedido se falta ou passou de 1 hora', async () => {
      const storage = await t.prepared();
      await t.linked(storage);
      const group = (id: string) =>
        direct(id, {
          chat: { kind: 'group', jid: '120363000000000001@g.us', authorNumber: '5511988880000', authorName: 'Autor Sintetico' },
        });
      const first = await storage.recordNotice(LINK, EVENT, false, group('g1'), later(120_000));
      expect(first).toEqual({ counted: true, stored: true, needsGroupName: '120363000000000001@g.us' });
      expect(await t.count('contact')).toBe(0);
      expect((await t.rows('SELECT author_name, author_number FROM message'))[0]).toEqual({
        author_name: 'Autor Sintetico',
        author_number: '5511988880000',
      });
      await t.admin().query("UPDATE conversation SET group_name = 'Grupo Sintetico', group_name_at = $1", [later(120_000)]);
      expect((await storage.recordNotice(LINK, EVENT, false, group('g2'), later(130_000))).needsGroupName).toBeUndefined();
      expect((await storage.recordNotice(LINK, EVENT, false, group('g3'), later(120_000 + HOUR + 1))).needsGroupName).toBe(
        '120363000000000001@g.us',
      );
    });

    it('marcador de tipo: tamanho informado, sem texto nem arquivo', async () => {
      const storage = await t.prepared();
      await t.linked(storage);
      await storage.recordNotice(LINK, EVENT, false, direct('a1', { kind: 'audio', text: null, mediaBytes: 1234 }), later(120_000));
      expect((await t.rows('SELECT kind, text, media_bytes, media_state FROM message'))[0]).toEqual({
        kind: 'audio',
        text: null,
        media_bytes: '1234',
        media_state: null,
      });
    });
  });

  describe('imagens', () => {
    const png = (size: number) => ({ mime: 'image/png', width: 10, height: 20, data: Buffer.alloc(size, 7) });

    it('guarda o arquivo e os metadados', async () => {
      const storage = await t.prepared();
      await t.linked(storage);
      await storage.recordNotice(LINK, EVENT, false, direct('i1', { kind: 'image', image: png(500) }), later(120_000));
      expect((await t.rows('SELECT media_state, image_mime, image_bytes, image_width, image_height FROM message'))[0]).toEqual({
        media_state: 'stored',
        image_mime: 'image/png',
        image_bytes: 500,
        image_width: 10,
        image_height: 20,
      });
      expect((await t.rows('SELECT length(data) AS size FROM image_file'))[0]?.size).toBe(500);
    });

    it('recusa com motivo sem perder o texto', async () => {
      const storage = await t.prepared();
      await t.linked(storage);
      const message = direct('i1', { kind: 'image', text: 'legenda', mediaBytes: 3_000_000, image: { reason: 'too_large' } });
      expect((await storage.recordNotice(LINK, EVENT, false, message, later(120_000))).stored).toBe(true);
      expect((await t.rows('SELECT text, media_state, media_reason, media_bytes FROM message'))[0]).toEqual({
        text: 'legenda',
        media_state: 'not_stored',
        media_reason: 'too_large',
        media_bytes: '3000000',
      });
      expect(await t.count('image_file')).toBe(0);
    });

    it('cota de 200 MB por conexão soma também o selado e mantém o texto', async () => {
      const storage = await t.prepared();
      await t.linked(storage);
      await storage.recordNotice(LINK, EVENT, false, direct('i1', { kind: 'image', image: png(100) }), later(120_000));
      await t.admin().query('UPDATE message SET image_bytes = $1', [IMAGE_QUOTA_BYTES - 150]);
      // Selo novo: a mensagem anterior continua contando.
      await t.admin().query('UPDATE connection SET seal = seal + 1');
      const fits = direct('i2', { kind: 'image', image: png(150) });
      expect((await storage.recordNotice(LINK, EVENT, false, fits, later(120_000))).stored).toBe(true);
      const over = direct('i3', { kind: 'image', text: 'legenda', image: png(1) });
      expect((await storage.recordNotice(LINK, EVENT, false, over, later(120_000))).stored).toBe(true);
      expect((await t.rows("SELECT text, media_state, media_reason FROM message WHERE external_id = 'i3'"))[0]).toEqual({
        text: 'legenda',
        media_state: 'not_stored',
        media_reason: 'quota',
      });
      expect(await t.count('image_file')).toBe(2);
    });
  });

  it('armazenamento fora: erro, nada contado nem guardado', async () => {
    const pauses = new Pauses();
    pauses.failAt = 'collect:locked';
    const storage = await t.prepared(pauses);
    const { owner } = await t.linked(storage);
    await expect(storage.recordNotice(LINK, EVENT, false, direct('m1'), later(120_000))).rejects.toBeInstanceOf(
      StorageUnavailableError,
    );
    expect(await t.count('message')).toBe(0);
    pauses.failAt = undefined;
    expect(await totals(storage, owner.id)).toBe(0);
  });

  it('a mensagem só tem as colunas declaradas (FR-014)', async () => {
    await t.prepared();
    const columns = (
      await t.rows("SELECT column_name FROM information_schema.columns WHERE table_name = 'message' ORDER BY 1")
    ).map((row) => row.column_name);
    expect(columns).toEqual(
      [
        'at', 'author_name', 'author_number', 'connection_id', 'conversation_id', 'external_id', 'id',
        'image_bytes', 'image_height', 'image_mime', 'image_width', 'kind', 'media_bytes', 'media_reason',
        'media_state', 'origin', 'seal', 'send_error', 'send_key', 'send_key_at', 'send_state', 'text',
        'text_truncated',
      ].sort(),
    );
  });
});
