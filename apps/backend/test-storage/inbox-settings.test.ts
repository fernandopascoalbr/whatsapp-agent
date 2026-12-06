// Configuração, aceite e nome do grupo sobre o PostgreSQL real (pnpm test:storage). Dados sintéticos.
import { describe, expect, it } from 'vitest';
import { CURRENT_ACCEPT_VERSION } from '../src/storage/index.js';
import { direct, later, LINK, NOW, useInbox } from './inbox-harness.js';

const GROUP = '120363000000000001@g.us';
const group = (id: string) =>
  direct(id, { chat: { kind: 'group', jid: GROUP, authorNumber: null, authorName: null } });

describe('configuração e aceite sobre o PostgreSQL real', () => {
  const t = useInbox('inbox-settings');

  it('sem conexão não há configuração', async () => {
    const storage = await t.prepared();
    expect(await storage.inbox.settings('00000000-0000-4000-8000-000000000000')).toBeUndefined();
  });

  it('lê aceite, início da coleta, prazo e estado do vínculo', async () => {
    const storage = await t.prepared();
    const { owner } = await t.linked(storage);
    expect(await storage.inbox.settings(owner.id)).toEqual({
      acceptedVersion: CURRENT_ACCEPT_VERSION,
      collectFrom: NOW,
      retentionDays: 30,
      sealedAt: null,
      linkState: 'linked',
    });
  });

  it('aceite depois do vínculo move o início da coleta; repetido não move', async () => {
    const storage = await t.prepared();
    const { owner, access } = await t.linked(storage, { accept: false });
    expect((await storage.inbox.settings(owner.id))?.acceptedVersion).toBeNull();
    expect(await storage.inbox.accept(owner.id, access, later(60_000))).toBe(true);
    expect(await storage.inbox.settings(owner.id)).toMatchObject({
      acceptedVersion: CURRENT_ACCEPT_VERSION,
      collectFrom: later(60_000),
    });
    expect(await storage.inbox.accept(owner.id, access, later(120_000))).toBe(true);
    expect((await storage.inbox.settings(owner.id))?.collectFrom).toEqual(later(60_000));
  });

  it('acesso vencido não aceita', async () => {
    const storage = await t.prepared();
    const { owner, access } = await t.linked(storage, { accept: false });
    expect(await storage.inbox.accept(owner.id, access, later(9 * 3_600_000))).toBe(false);
    expect((await storage.inbox.settings(owner.id))?.acceptedVersion).toBeNull();
  });

  it('o nome do grupo vale só para a conversa da conexão com aquele vínculo', async () => {
    const storage = await t.prepared();
    await t.linked(storage);
    const stored = await storage.recordNotice(LINK, 'messages.upsert', false, group('g1'), later(120_000));
    expect(stored.needsGroupName).toBe(GROUP);
    await storage.inbox.setGroupName(`wa-${'z'.repeat(32)}`, GROUP, 'outro', later(180_000));
    expect(await t.rows('SELECT group_name FROM conversation')).toEqual([{ group_name: null }]);
    await storage.inbox.setGroupName(LINK, GROUP, 'Sintético', later(180_000));
    expect(await t.rows('SELECT group_name, group_name_at FROM conversation')).toEqual([
      { group_name: 'Sintético', group_name_at: later(180_000) },
    ]);
    const again = await storage.recordNotice(LINK, 'messages.upsert', false, group('g2'), later(240_000));
    expect(again.needsGroupName).toBeUndefined();
  });
});
