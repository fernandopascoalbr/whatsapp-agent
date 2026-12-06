// Selagem na redefinição de senha, no PostgreSQL real (pnpm test:storage): atomicidade com a senha,
// intercalação com a coleta e leituras. Esperas por pg_stat_activity, nunca por tempo. Dados sintéticos.
import { describe, expect, it } from 'vitest';
import { tokenHash } from '../src/features/accounts/index.js';
import type { StoredAccount } from '../src/storage/accounts.js';
import { account, direct, HOUR, later, LINK, NOW, Pauses, useInbox } from './inbox-harness.js';

const EVENT = 'messages.upsert';
const at = later(120_000);
const PAGE = { limit: 50 };
const KEY = Buffer.alloc(32, 1);
const NEXT = 'scrypt$sintetico$2';

describe('selagem pela redefinição de senha', () => {
  const t = useInbox('inbox-seal');
  type Storage = Awaited<ReturnType<typeof t.prepared>>;

  async function setup(pauses?: Pauses) {
    const storage = await t.prepared(pauses);
    const session = await t.linked(storage);
    const boss = account({ name: 'sentinela.chefe', role: 'administrator' });
    expect(await storage.accounts.create(boss)).toBe('created');
    const chief = (await storage.accounts.findByName(boss.name)) as StoredAccount;
    const requester = tokenHash('acesso-sintetico-chefe');
    expect(await storage.accounts.openAccess(chief.id, chief.passwordHash, requester, NOW, later(8 * HOUR))).toBe(true);
    const seal = (sealAt: Date | undefined = at, now = NOW, token = requester) =>
      storage.accounts.replacePassword(session.owner.id, NEXT, true, KEY, { token, now, sealAt });
    return { storage, requester, seal, ...session };
  }

  const put = async (storage: Storage, id: string) =>
    expect((await storage.recordNotice(LINK, EVENT, false, direct(id), at)).stored).toBe(true);
  const state = async () => (await t.rows('SELECT seal, sealed_at FROM connection'))[0];
  const password = async (name = 'sentinela.comum') =>
    (await t.rows('SELECT password_hash FROM account WHERE name = $1', [name]))[0]?.password_hash;
  const visible = async (storage: Storage, owner: StoredAccount) => {
    const now = later(10 * 60_000);
    return {
      conversations: (await storage.inbox.conversations(owner.id, PAGE, now)).items,
      contacts: (await storage.inbox.contacts(owner.id, PAGE, now)).items,
      media: (await storage.inbox.media(owner.id, undefined, PAGE, now)).items,
    };
  };

  it('sela: o selo avança, o horário fica e nenhuma leitura devolve o anterior', async () => {
    const { storage, seal, owner } = await setup();
    await put(storage, 'm1');
    const [conversation] = (await visible(storage, owner)).conversations;
    expect(conversation).toBeDefined();
    expect(await seal()).toBe(true);
    expect(await state()).toMatchObject({ seal: 1, sealed_at: at });
    expect(await password()).toBe(NEXT);
    expect(await visible(storage, owner)).toEqual({ conversations: [], contacts: [], media: [] });
    expect(await storage.inbox.messages(owner.id, conversation!.id, PAGE, later(600_000))).toBeUndefined();
    expect((await storage.inbox.settings(owner.id))?.sealedAt).toEqual(at);
    expect(await t.count('message')).toBe(1);
  });

  it('falha injetada antes do commit desfaz selagem e senha: senha antiga, mesmo selo, conteúdo legível', async () => {
    const pauses = new Pauses();
    const { storage, seal, owner } = await setup(pauses);
    await put(storage, 'm1');
    pauses.failAt = 'seal:before-commit';
    await expect(seal()).rejects.toThrow();
    pauses.failAt = undefined;
    expect(await state()).toMatchObject({ seal: 0, sealed_at: null });
    expect(await password()).toBe('scrypt$sintetico$1');
    expect((await visible(storage, owner)).conversations).toHaveLength(1);
  });

  it('acesso vencido ou desconhecido não sela nem troca a senha', async () => {
    const { storage, seal, requester, owner } = await setup();
    await put(storage, 'm1');
    expect(await seal(at, later(9 * HOUR))).toBe(false);
    expect(await seal(at, NOW, tokenHash('acesso-inexistente'))).toBe(false);
    expect(await state()).toMatchObject({ seal: 0, sealed_at: null });
    expect(await password()).toBe('scrypt$sintetico$1');
    expect(await t.count('access')).toBe(2);
    expect(requester).toBeDefined();
    expect((await visible(storage, owner)).conversations).toHaveLength(1);
  });

  it('conteúdo novo convive com o selado (mesmo contato e mesma mensagem) e só o novo é lido', async () => {
    const { storage, seal, owner } = await setup();
    await put(storage, 'm1');
    expect(await seal()).toBe(true);
    await put(storage, 'm1');
    expect(await t.count('message')).toBe(2);
    expect(await t.count('contact')).toBe(2);
    const read = await visible(storage, owner);
    expect(read.conversations).toHaveLength(1);
    expect(read.contacts).toHaveLength(1);
  });

  it('o selado sai pelo prazo', async () => {
    const { storage, seal } = await setup();
    await put(storage, 'm1');
    expect(await seal()).toBe(true);
    for (let work = 1; work > 0; ) work = await storage.inbox.purge(later(1000 * 24 * HOUR));
    expect(await t.count('message')).toBe(0);
  });

  it('sem sealAt (recuperação) e troca da própria senha não selam', async () => {
    const { storage, owner } = await setup();
    await put(storage, 'm1');
    expect(await storage.accounts.replacePassword(owner.id, NEXT, false, KEY)).toBe(true);
    expect(await state()).toMatchObject({ seal: 0, sealed_at: null });
    const access = tokenHash('acesso-proprio');
    await storage.accounts.openAccess(owner.id, NEXT, access, NOW, later(HOUR));
    expect(await storage.accounts.changePassword(owner.id, NEXT, 'scrypt$sintetico$3', access, NOW)).toBe(true);
    expect(await state()).toMatchObject({ seal: 0, sealed_at: null });
    expect((await visible(storage, owner)).conversations).toHaveLength(1);
  });

  it('conta sem conteúdo, com conexão ou sem conexão, responde igual', async () => {
    const { storage, seal } = await setup();
    expect(await seal()).toBe(true);
    const other = account({ name: 'sentinela.outra' });
    expect(await storage.accounts.create(other)).toBe('created');
    const found = (await storage.accounts.findByName(other.name)) as StoredAccount;
    const requester = tokenHash('acesso-sintetico-chefe');
    expect(
      await storage.accounts.replacePassword(found.id, NEXT, true, KEY, { token: requester, now: NOW, sealAt: at }),
    ).toBe(true);
    expect(await t.count('connection')).toBe(1);
  });

  it('coleta pausada x redefinição: a mensagem fica guardada no selo antigo, selada depois', async () => {
    const pauses = new Pauses();
    const { storage, seal, owner } = await setup(pauses);
    const gate = pauses.pause('collect:locked');
    const collecting = storage.recordNotice(LINK, EVENT, false, direct('m1'), at);
    await gate.reached;
    const sealing = seal();
    await t.blocked();
    gate.release();
    expect(await collecting).toEqual({ counted: true, stored: true });
    expect(await sealing).toBe(true);
    expect((await t.rows('SELECT seal FROM message'))[0]?.seal).toBe(0);
    expect((await visible(storage, owner)).conversations).toEqual([]);
  });

  it('redefinição pausada x coleta: a coleta espera e guarda já no selo novo', async () => {
    const pauses = new Pauses();
    const { storage, seal, owner } = await setup(pauses);
    const gate = pauses.pause('seal:locked');
    const sealing = seal();
    await gate.reached;
    const collecting = storage.recordNotice(LINK, EVENT, false, direct('m1'), at);
    await t.blocked();
    gate.release();
    expect(await sealing).toBe(true);
    expect(await collecting).toEqual({ counted: true, stored: true });
    expect((await t.rows('SELECT seal FROM message'))[0]?.seal).toBe(1);
    expect((await visible(storage, owner)).conversations).toHaveLength(1);
  });
});
