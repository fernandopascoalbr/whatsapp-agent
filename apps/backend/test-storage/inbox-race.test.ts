// Intercalações da coleta com quem altera a condição dela, no PostgreSQL real (research R9). A
// espera é detectada em pg_stat_activity, nunca por tempo. Somente dados sintéticos.
import { describe, expect, it } from 'vitest';
import { direct, later, LINK, NOW, Pauses, useInbox } from './inbox-harness.js';

const EVENT = 'messages.upsert';
const at = later(120_000);

describe('coleta x mudanças concorrentes', () => {
  const t = useInbox('inbox-race');

  async function paused() {
    const pauses = new Pauses();
    const storage = await t.prepared(pauses);
    const session = await t.linked(storage);
    return { pauses, storage, ...session };
  }

  const totals = (storage: Awaited<ReturnType<typeof t.prepared>>, id: string) =>
    storage.readNotices(id).then((notices) => notices.total);

  it('coleta pausada x desativação: a mensagem fica guardada antes da desativação (US2.8)', async () => {
    const { pauses, storage, owner } = await paused();
    const gate = pauses.pause('collect:locked');
    const collecting = storage.recordNotice(LINK, EVENT, false, direct('m1'), at);
    await gate.reached;
    const deactivating = storage.accounts.setActive(owner.id, false, at);
    await t.blocked();
    gate.release();
    expect(await collecting).toEqual({ counted: true, stored: true });
    await deactivating;
    expect(await t.count('message')).toBe(1);
    expect((await t.rows('SELECT active FROM account'))[0]?.active).toBe(false);
  });

  it('desativação pausada x coleta: a mensagem só é contada, nunca guardada depois', async () => {
    const { pauses, storage, owner } = await paused();
    const gate = pauses.pause('deactivate:locked');
    const deactivating = storage.accounts.setActive(owner.id, false, at);
    await gate.reached;
    const collecting = storage.recordNotice(LINK, EVENT, false, direct('m1'), at);
    await t.blocked();
    gate.release();
    await deactivating;
    expect(await collecting).toEqual({ counted: true, stored: false });
    expect(await t.count('message')).toBe(0);
    expect(await totals(storage, owner.id)).toBe(1);
  });

  it('coleta pausada x beginEnding: guardada, e só depois o vínculo passa a `ending`', async () => {
    const { pauses, storage, owner, access, name } = await paused();
    const gate = pauses.pause('collect:locked');
    const collecting = storage.recordNotice(LINK, EVENT, false, direct('m1'), at);
    await gate.reached;
    const ending = storage.connections.beginEnding(owner.id, name, access, NOW);
    await t.blocked();
    gate.release();
    expect((await collecting).stored).toBe(true);
    expect(await ending).toBe(true);
    expect(await t.count('message')).toBe(1);
  });

  it('beginEnding em curso x coleta: a coleta espera e só conta', async () => {
    const { storage } = await paused();
    const held = await t.holder();
    await held.client.query("UPDATE connection SET link_state = 'ending'");
    const collecting = storage.recordNotice(LINK, EVENT, false, direct('m1'), at);
    await t.blocked();
    await held.release();
    expect(await collecting).toEqual({ counted: true, stored: false });
    expect(await t.count('message')).toBe(0);
  });

  it('coleta pausada x novo beginLink: guardada sob o vínculo antigo; o novo vale depois', async () => {
    const { pauses, storage, owner, access } = await paused();
    const gate = pauses.pause('collect:locked');
    const collecting = storage.recordNotice(LINK, EVENT, false, direct('m1'), at);
    await gate.reached;
    const linking = storage.connections.beginLink(owner.id, `wa-${'b'.repeat(32)}`, access, later(60_000), 1);
    await t.blocked();
    gate.release();
    expect((await collecting).stored).toBe(true);
    expect(await linking).toBe(true);
    expect(await t.count('message')).toBe(1);
  });

  it('novo beginLink em curso x coleta pelo nome antigo: nada é contado nem guardado', async () => {
    const { storage } = await paused();
    const held = await t.holder();
    await held.client.query(`UPDATE connection SET link_name = 'wa-${'b'.repeat(32)}', link_state = 'creating'`);
    const collecting = storage.recordNotice(LINK, EVENT, false, direct('m1'), at);
    await t.blocked();
    await held.release();
    expect(await collecting).toEqual({ counted: false, stored: false });
    expect(await t.count('message')).toBe(0);
  });

  it('aceite em curso x coleta: a coleta espera e depois guarda', async () => {
    const pauses = new Pauses();
    const storage = await t.prepared(pauses);
    await t.linked(storage, { accept: false });
    const held = await t.holder();
    await held.client.query('UPDATE connection SET accepted_version = 1, accepted_at = now()');
    const collecting = storage.recordNotice(LINK, EVENT, false, direct('m1'), at);
    await t.blocked();
    await held.release();
    expect(await collecting).toEqual({ counted: true, stored: true });
  });

  it('ordem de travas: coleta, redefinição de senha e beginEnding em paralelo não geram impasse', async () => {
    const { pauses, storage, owner, access, name } = await paused();
    const gate = pauses.pause('collect:locked');
    const collecting = storage.recordNotice(LINK, EVENT, false, direct('m1'), at);
    await gate.reached;
    const replacing = storage.accounts.replacePassword(owner.id, 'scrypt$sintetico$2', true, Buffer.alloc(32, 1), {
      token: access,
      now: NOW,
    });
    const ending = storage.connections.beginEnding(owner.id, name, access, NOW);
    await t.blocked(2);
    gate.release();
    const settled = await Promise.allSettled([collecting, replacing, ending]);
    expect(settled.map((result) => result.status)).toEqual(['fulfilled', 'fulfilled', 'fulfilled']);
    expect(await t.count('message')).toBe(1);
    expect((await t.rows('SELECT password_hash FROM account'))[0]?.password_hash).toBe('scrypt$sintetico$2');
  });
});
