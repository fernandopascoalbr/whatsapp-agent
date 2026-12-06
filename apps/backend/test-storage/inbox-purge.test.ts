// Descarte, retenção e apagar tudo sobre o PostgreSQL real (pnpm test:storage). Dados sintéticos.
import { describe, expect, it } from 'vitest';
import { StorageUnavailableError } from '../src/storage/index.js';
import { direct, HOUR, later, LINK, NOW, Pauses, useInbox } from './inbox-harness.js';

const EVENT = 'messages.upsert';
const DAY = 24 * HOUR;
const PAGE = { limit: 50 };

describe('descarte sobre o PostgreSQL real', () => {
  const t = useInbox('inbox-purge');
  type Storage = Awaited<ReturnType<typeof t.prepared>>;

  const put = async (storage: Storage, id: string, atMs: number, number = '5511999990000') => {
    const at = later(atMs);
    const result = await storage.recordNotice(
      LINK,
      EVENT,
      false,
      direct(id, { rawAt: at, chat: { kind: 'direct', number, name: null } }),
      at,
    );
    expect(result.stored).toBe(true);
  };
  /** O acesso do teste vale até o horário pedido. */
  const extend = (until: Date) => t.admin().query('UPDATE access SET expires_at = $1', [until]);
  /** Repete o passo até esgotar, como o serviço. */
  const drain = async (storage: Storage, now: Date) => {
    let steps = 0;
    while ((await storage.inbox.purge(now)) > 0) steps += 1;
    return steps;
  };

  it('apaga por prazo em lotes de 1.000, depois conversas e contatos sem mensagem', async () => {
    const storage = await t.prepared();
    await t.linked(storage);
    await put(storage, 'm0', HOUR);
    // 2.499 cópias vencidas, por SQL, na mesma conversa.
    await t.admin().query(
      `INSERT INTO message (id, connection_id, conversation_id, seal, external_id, at, origin, kind, text)
       SELECT gen_random_uuid(), connection_id, conversation_id, seal, 'x' || n, at, origin, kind, text
       FROM message, generate_series(1, 2499) AS n`,
    );
    await t.admin().query(
      `INSERT INTO image_file (message_id, data) SELECT id, '\\x01'::bytea FROM message WHERE external_id = 'x1'`,
    );
    expect(await t.count('message')).toBe(2500);
    const later31 = later(31 * DAY);
    expect(await storage.inbox.purge(later31)).toBe(1000);
    expect(await t.count('message')).toBe(1500);
    expect(await storage.inbox.purge(later31)).toBe(1000);
    expect(await storage.inbox.purge(later31)).toBe(500);
    expect(await t.count('message')).toBe(0);
    expect(await t.count('image_file')).toBe(0);
    // Conversa e contato ficaram sem mensagem: saem nos passos seguintes.
    expect(await drain(storage, later31)).toBe(2);
    expect(await t.count('conversation')).toBe(0);
    expect(await t.count('contact')).toBe(0);
    expect(await t.count('connection')).toBe(1);
  });

  it('o selado também sai pelo prazo; o que não venceu fica', async () => {
    const storage = await t.prepared();
    await t.linked(storage);
    await put(storage, 'velho', HOUR);
    await t.admin().query('UPDATE connection SET seal = seal + 1');
    await put(storage, 'novo', 20 * DAY);
    await drain(storage, later(31 * DAY));
    expect((await t.rows('SELECT external_id FROM message')).map((row) => row.external_id)).toEqual(['novo']);
    expect(await t.count('conversation')).toBe(1);
    expect(await t.count('contact')).toBe(1);
  });

  it('reduzir apaga o que passou do novo prazo; aumentar não recupera', async () => {
    const storage = await t.prepared();
    const { owner, access } = await t.linked(storage);
    await put(storage, 'dia2', 2 * DAY, '5511999990001');
    await put(storage, 'dia8', 8 * DAY, '5511999990002');
    const now = later(10 * DAY);
    await extend(later(11 * DAY));
    expect(await storage.inbox.setRetention(owner.id, 5, access, now)).toBe(true);
    expect((await storage.inbox.conversations(owner.id, PAGE, now)).items).toHaveLength(1);
    await drain(storage, now);
    expect((await t.rows('SELECT external_id FROM message')).map((row) => row.external_id)).toEqual(['dia8']);
    expect(await t.count('contact')).toBe(1);
    // Aumentar não traz de volta o que foi apagado.
    expect(await storage.inbox.setRetention(owner.id, 90, access, now)).toBe(true);
    expect((await storage.inbox.conversations(owner.id, PAGE, now)).items).toHaveLength(1);
    expect((await storage.inbox.settings(owner.id))?.retentionDays).toBe(90);
  });

  it('aumentar apaga antes o que já venceu e ainda não foi apagado', async () => {
    const storage = await t.prepared();
    const { owner, access } = await t.linked(storage);
    await put(storage, 'dia1', DAY);
    const now = later(40 * DAY);
    await extend(later(41 * DAY));
    expect((await storage.inbox.conversations(owner.id, PAGE, now)).items).toEqual([]);
    expect(await storage.inbox.setRetention(owner.id, 90, access, now)).toBe(true);
    expect(await t.count('message')).toBe(0);
    expect((await storage.inbox.conversations(owner.id, PAGE, now)).items).toEqual([]);
  });

  it('acesso encerrado: retenção e apagar tudo recusados, nada muda', async () => {
    const storage = await t.prepared();
    const { owner, access } = await t.linked(storage);
    await put(storage, 'm1', HOUR);
    const expired = later(9 * HOUR);
    expect(await storage.inbox.setRetention(owner.id, 90, access, expired)).toBe(false);
    expect(await storage.inbox.erase(owner.id, access, expired)).toBe(false);
    expect(await t.count('message')).toBe(1);
    expect((await storage.inbox.settings(owner.id))?.retentionDays).toBe(30);
  });

  it('apagar tudo remove selado e não selado e preserva conexão, retenção, aceite e avisos', async () => {
    const storage = await t.prepared();
    const { owner, access } = await t.linked(storage);
    await storage.inbox.setRetention(owner.id, 60, access, NOW);
    await put(storage, 'selado', HOUR);
    await t.admin().query('UPDATE connection SET seal = seal + 1');
    await put(storage, 'vivo', 2 * HOUR);
    const before = await t.rows('SELECT accepted_version, retention_days, link_name, link_state FROM connection');
    const notices = await t.count('notice');
    const now = later(3 * HOUR);
    expect(await storage.inbox.erase(owner.id, access, now)).toBe(true);
    expect((await storage.inbox.conversations(owner.id, PAGE, now)).items).toEqual([]);
    await drain(storage, now);
    for (const table of ['message', 'conversation', 'contact']) expect(await t.count(table)).toBe(0);
    expect(await t.rows('SELECT accepted_version, retention_days, link_name, link_state FROM connection')).toEqual(before);
    expect(await t.count('notice')).toBe(notices);
    // O conteúdo seguinte nasce no selo novo e é legível.
    await put(storage, 'depois', 4 * HOUR);
    expect((await storage.inbox.conversations(owner.id, PAGE, later(5 * HOUR))).items).toHaveLength(1);
  });

  it('coleta pausada em `collect:locked` x descarte: a conversa em uso não é apagada', async () => {
    const pauses = new Pauses();
    const storage = await t.prepared(pauses);
    await t.linked(storage);
    await put(storage, 'velha', HOUR);
    const now = later(31 * DAY);
    const gate = pauses.pause('collect:locked');
    const incoming = storage.recordNotice(LINK, EVENT, false, direct('nova', { rawAt: now }), now);
    await gate.reached;
    const purging = storage.inbox.purge(now);
    await t.blocked();
    gate.release();
    expect((await incoming).stored).toBe(true);
    await purging;
    await drain(storage, now);
    expect((await t.rows('SELECT external_id FROM message')).map((row) => row.external_id)).toEqual(['nova']);
    expect(await t.count('conversation')).toBe(1);
    expect(await t.count('contact')).toBe(1);
  });

  it('coleta pausada x retenção e x apagar tudo: a mensagem segue a ordem das travas', async () => {
    const pauses = new Pauses();
    const storage = await t.prepared(pauses);
    const { owner, access } = await t.linked(storage);
    // Retenção: a mensagem em curso é guardada; depois dela, o novo prazo vale.
    let gate = pauses.pause('collect:locked');
    let incoming = storage.recordNotice(LINK, EVENT, false, direct('m1', { rawAt: later(HOUR) }), later(HOUR));
    await gate.reached;
    const changing = storage.inbox.setRetention(owner.id, 2, access, later(2 * HOUR));
    await t.blocked();
    gate.release();
    expect((await incoming).stored).toBe(true);
    expect(await changing).toBe(true);
    expect((await storage.inbox.settings(owner.id))?.retentionDays).toBe(2);
    // Passados 3 dias, a mensagem segue o prazo novo, não o antigo.
    expect((await storage.inbox.conversations(owner.id, PAGE, later(3 * DAY))).items).toEqual([]);
    expect((await storage.inbox.conversations(owner.id, PAGE, later(DAY))).items).toHaveLength(1);
    // Apagar tudo: a mensagem em curso fica antes e é apagada junto.
    gate = pauses.pause('collect:locked');
    incoming = storage.recordNotice(LINK, EVENT, false, direct('m2', { rawAt: later(3 * HOUR) }), later(3 * HOUR));
    await gate.reached;
    const erasing = storage.inbox.erase(owner.id, access, later(4 * HOUR));
    await t.blocked();
    gate.release();
    expect((await incoming).stored).toBe(true);
    expect(await erasing).toBe(true);
    expect((await storage.inbox.conversations(owner.id, PAGE, later(5 * HOUR))).items).toEqual([]);
    await drain(storage, later(5 * HOUR));
    expect(await t.count('message')).toBe(0);
  });

  it('anula a chave de envio de 24 h e passa `sending` esquecida a `unconfirmed`', async () => {
    const storage = await t.prepared();
    await t.linked(storage);
    await put(storage, 'm1', HOUR);
    await t.admin().query(
      `INSERT INTO message (id, connection_id, conversation_id, seal, at, origin, kind, text,
         send_state, send_key, send_key_at)
       SELECT gen_random_uuid(), connection_id, conversation_id, seal, at, 'platform', 'text', 'resposta',
         'sending', gen_random_uuid(), at FROM message`,
    );
    await drain(storage, later(HOUR + 10 * 60_000));
    expect(await t.rows("SELECT send_state, send_key IS NULL AS free FROM message WHERE origin = 'platform'")).toEqual([
      { send_state: 'unconfirmed', free: false },
    ]);
    await drain(storage, later(26 * HOUR));
    expect(await t.rows("SELECT send_state, send_key IS NULL AS free FROM message WHERE origin = 'platform'")).toEqual([
      { send_state: 'unconfirmed', free: true },
    ]);
  });

  it('armazenamento fora e de volta: o descarte falha sem apagar nada e retoma', async () => {
    const storage = await t.prepared();
    await t.linked(storage);
    await put(storage, 'm1', HOUR);
    const holder = await t.holder();
    await holder.client.query('LOCK TABLE message IN ACCESS EXCLUSIVE MODE');
    await expect(storage.inbox.purge(later(31 * DAY))).rejects.toBeInstanceOf(StorageUnavailableError);
    await holder.release(false);
    expect(await t.count('message')).toBe(1);
    await drain(storage, later(31 * DAY));
    expect(await t.count('message')).toBe(0);
  });
});
