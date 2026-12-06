// Paridade do falso com as regras da coleta sobre o PostgreSQL real (test-storage/inbox-collect.test.ts):
// os mesmos casos que não dependem de travas.
import { describe, expect, it } from 'vitest';
import { tokenHash } from '../src/features/accounts/index.js';
import { CURRENT_ACCEPT_VERSION, IMAGE_QUOTA_BYTES, type InboundMessage } from '../src/storage/index.js';
import { FakeStorage } from './fake-storage.js';

const NOW = new Date('2026-01-01T12:00:00.000Z');
const HOUR = 3_600_000;
const later = (ms: number) => new Date(NOW.getTime() + ms);
const LINK = `wa-${'a'.repeat(32)}`;
const EVENT = 'messages.upsert';
const at = later(120_000);

const direct = (id: string, changes: Partial<InboundMessage> = {}): InboundMessage => ({
  externalId: id,
  fromMe: false,
  rawAt: later(60_000),
  kind: 'text',
  text: `texto ${id}`,
  textTruncated: false,
  mediaBytes: null,
  chat: { kind: 'direct', number: '5511999990000', name: 'Contato Sintetico' },
  ...changes,
});
const png = (size: number) => ({ mime: 'image/png', width: 10, height: 20, data: Buffer.alloc(size, 7) });

async function linked(accept: boolean) {
  const storage = new FakeStorage();
  await storage.accounts.create({
    name: 'sentinela.comum',
    passwordHash: 'scrypt$sintetico$1',
    role: 'common',
    mustChangePassword: false,
    createdAt: NOW,
  });
  const owner = (await storage.accounts.findByName('sentinela.comum'))!;
  const access = tokenHash('acesso');
  await storage.accounts.openAccess(owner.id, owner.passwordHash, access, NOW, later(8 * HOUR));
  await storage.connections.beginLink(owner.id, LINK, access, NOW, accept ? CURRENT_ACCEPT_VERSION : undefined);
  await storage.connections.confirmLink(LINK);
  return { storage, owner, access };
}

describe('fake-inbox (paridade com a coleta real)', () => {
  it('sem aceite, só conta', async () => {
    const { storage, owner } = await linked(false);
    expect(await storage.recordNotice(LINK, EVENT, false, direct('m1'), at)).toEqual({ counted: true, stored: false });
    expect(storage.inbox.messages).toEqual([]);
    expect((await storage.readNotices(owner.id)).total).toBe(1);
  });

  it('com o vínculo em `ending`, só conta', async () => {
    const { storage, owner, access } = await linked(true);
    await storage.connections.beginEnding(owner.id, LINK, access, NOW);
    expect(await storage.recordNotice(LINK, EVENT, false, direct('m1'), at)).toEqual({ counted: true, stored: false });
  });

  it('conta desativada só conta; reativada, guarda só o posterior', async () => {
    const { storage, owner } = await linked(true);
    await storage.accounts.setActive(owner.id, false, later(HOUR));
    expect((await storage.recordNotice(LINK, EVENT, false, direct('m1'), later(HOUR))).stored).toBe(false);
    await storage.accounts.setActive(owner.id, true, later(2 * HOUR));
    expect((await storage.recordNotice(LINK, EVENT, false, direct('m2', { rawAt: later(HOUR + 60_000) }), later(3 * HOUR))).stored).toBe(false);
    expect((await storage.recordNotice(LINK, EVENT, false, direct('m3', { rawAt: later(2 * HOUR + 1) }), later(3 * HOUR))).stored).toBe(true);
    expect(storage.inbox.messages).toHaveLength(1);
  });

  it('horário bruto anterior ao início da coleta, só conta', async () => {
    const { storage } = await linked(true);
    const old = direct('m1', { rawAt: new Date(NOW.getTime() - 1) });
    expect((await storage.recordNotice(LINK, EVENT, false, old, NOW)).stored).toBe(false);
  });

  it('guarda uma vez; repetição não conta; `at` é o menor', async () => {
    const { storage, owner } = await linked(true);
    expect(await storage.recordNotice(LINK, EVENT, false, direct('m1', { rawAt: later(10 * HOUR) }), later(HOUR))).toEqual({
      counted: true,
      stored: true,
    });
    expect(await storage.recordNotice(LINK, EVENT, false, direct('m1'), later(HOUR))).toEqual({
      counted: false,
      stored: false,
      repeated: true,
    });
    expect((await storage.readNotices(owner.id)).total).toBe(1);
    expect(storage.inbox.messages.map((m) => m.at)).toEqual([later(HOUR)]);
    expect([storage.inbox.contacts.length, storage.inbox.conversations.length]).toEqual([1, 1]);
  });

  it('grupo sem contato, nome pedido se falta ou passou de 1 hora', async () => {
    const { storage } = await linked(true);
    const group = (id: string) =>
      direct(id, { chat: { kind: 'group', jid: '120363000000000001@g.us', authorNumber: '5511988880000', authorName: 'Autor' } });
    const first = await storage.recordNotice(LINK, EVENT, false, group('g1'), at);
    expect(first).toEqual({ counted: true, stored: true, needsGroupName: '120363000000000001@g.us' });
    expect(storage.inbox.contacts).toEqual([]);
    const [conversation] = storage.inbox.conversations;
    conversation!.groupName = 'Grupo';
    conversation!.groupNameAt = at;
    expect((await storage.recordNotice(LINK, EVENT, false, group('g2'), later(130_000))).needsGroupName).toBeUndefined();
    expect((await storage.recordNotice(LINK, EVENT, false, group('g3'), later(120_000 + HOUR + 1))).needsGroupName).toBeDefined();
  });

  it('imagem guardada, recusa com motivo e cota de 200 MB mantendo o texto', async () => {
    const { storage } = await linked(true);
    await storage.recordNotice(LINK, EVENT, false, direct('i1', { kind: 'image', image: png(100) }), at);
    expect(storage.inbox.messages[0]).toMatchObject({ mediaState: 'stored', imageBytes: 100 });
    const refused = direct('i2', { kind: 'image', text: 'legenda', mediaBytes: 3_000_000, image: { reason: 'too_large' } });
    await storage.recordNotice(LINK, EVENT, false, refused, at);
    expect(storage.inbox.messages[1]).toMatchObject({ mediaState: 'not_stored', mediaReason: 'too_large', text: 'legenda' });
    storage.inbox.messages[0]!.imageBytes = IMAGE_QUOTA_BYTES - 100;
    await storage.recordNotice(LINK, EVENT, false, direct('i3', { kind: 'image', text: 'legenda', image: png(101) }), at);
    expect(storage.inbox.messages[2]).toMatchObject({ mediaState: 'not_stored', mediaReason: 'quota', text: 'legenda' });
  });

  it('marcador de tipo guarda o tamanho informado, sem texto', async () => {
    const { storage } = await linked(true);
    await storage.recordNotice(LINK, EVENT, false, direct('a1', { kind: 'audio', text: null, mediaBytes: 1234 }), at);
    expect(storage.inbox.messages[0]).toMatchObject({ kind: 'audio', text: null, mediaBytes: 1234, mediaState: null });
  });
});
