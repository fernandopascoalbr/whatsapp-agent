// Resposta manual no PostgreSQL real (pnpm test:storage): chave de envio, confirmação, reconciliação
// com o aviso e adoção. Esperas por pg_stat_activity, nunca por tempo. Dados sintéticos.
import { describe, expect, it } from 'vitest';
import type { BeginSend } from '../src/storage/index.js';
import { direct, HOUR, later, LINK, NOW, useInbox } from './inbox-harness.js';

const EVENT = 'messages.upsert';
const PAGE = { limit: 50 };
const MINUTE = 60_000;
const KEY = '3f2b8c1e-6a4d-4b7e-9c10-0a1b2c3d4e5f';
const OTHER_KEY = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
const TEXT = 'SENTINELA-resposta';
const sent = later(3 * MINUTE);

describe('resposta manual no armazenamento', () => {
  const t = useInbox('inbox-send');

  async function setup() {
    const storage = await t.prepared();
    const session = await t.linked(storage);
    expect((await storage.recordNotice(LINK, EVENT, false, direct('in1'), later(2 * MINUTE))).stored).toBe(true);
    const [conversation] = (await storage.inbox.conversations(session.owner.id, PAGE, sent)).items;
    const begin = (changes: Partial<BeginSend> = {}) =>
      storage.inbox.beginSend({
        accountId: session.owner.id,
        conversationId: conversation!.id,
        linkName: LINK,
        key: KEY,
        text: TEXT,
        now: sent,
        allow: () => true,
        ...changes,
      });
    const outgoing = () =>
      t.rows(
        `SELECT id, external_id, send_state, send_error, send_key, text, origin FROM message
         WHERE origin <> 'received' ORDER BY at, id`,
      );
    const notice = (id: string, changes = {}, now = later(4 * MINUTE)) =>
      storage.recordNotice(LINK, EVENT, false, direct(id, { fromMe: true, text: TEXT, ...changes }), now);
    return { storage, conversation: conversation!, begin, outgoing, notice, ...session };
  }

  it('cria a linha sending e devolve a existente para a mesma chave e o mesmo texto', async () => {
    const { begin, outgoing } = await setup();
    const first = await begin();
    expect(first).toMatchObject({ outcome: 'started', item: { origin: 'platform', text: TEXT, send: { state: 'sending' } } });
    const again = await begin();
    expect(again).toMatchObject({ outcome: 'existing', item: { send: { state: 'sending' } } });
    expect(await outgoing()).toHaveLength(1);
  });

  it('dois pedidos simultâneos da mesma chave: uma linha e um só vencedor', async () => {
    const { begin, outgoing } = await setup();
    const lock = await t.holder();
    await lock.client.query('SELECT 1 FROM connection FOR UPDATE');
    const both = Promise.all([begin(), begin()]);
    await t.blocked(2);
    await lock.release();
    const results = (await both).map((item) => item.outcome).sort();
    expect(results).toEqual(['existing', 'started']);
    expect(await outgoing()).toHaveLength(1);
  });

  it('mesma chave com texto diferente é reconhecida e não muda a linha', async () => {
    const { begin, outgoing } = await setup();
    await begin();
    expect(await begin({ text: 'outro texto' })).toEqual({ outcome: 'key_reused' });
    expect((await outgoing())[0]?.text).toBe(TEXT);
  });

  it('chave igual em selo novo é nova', async () => {
    const { storage, begin, outgoing, owner } = await setup();
    await begin();
    await t.rows('UPDATE connection SET seal = seal + 1');
    expect((await storage.recordNotice(LINK, EVENT, false, direct('in2'), later(5 * MINUTE))).stored).toBe(true);
    const [fresh] = (await storage.inbox.conversations(owner.id, PAGE, later(6 * MINUTE))).items;
    const second = await begin({ conversationId: fresh!.id });
    expect(second.outcome).toBe('started');
    expect(await outgoing()).toHaveLength(2);
  });

  it('recusas sem linha: conversa ausente, alheia ou de grupo, vínculo trocado e limite', async () => {
    const { storage, begin, outgoing } = await setup();
    expect(await begin({ conversationId: KEY })).toEqual({ outcome: 'absent' });
    expect(await begin({ linkName: 'wa-outro' })).toEqual({ outcome: 'not_connected' });
    expect(await begin({ allow: () => false })).toEqual({ outcome: 'limited' });
    const group = { kind: 'group' as const, jid: '120363000000000000@g.us', authorNumber: null, authorName: null };
    expect((await storage.recordNotice(LINK, EVENT, false, direct('g1', { chat: group }), later(2 * MINUTE))).stored).toBe(true);
    const groupId = (await t.rows("SELECT id FROM conversation WHERE kind = 'group'"))[0]?.id as string;
    expect(await begin({ conversationId: groupId })).toEqual({ outcome: 'read_only' });
    expect(await outgoing()).toHaveLength(0);
  });

  it('a chamada de limite só ocorre quando uma linha nova seria criada', async () => {
    const { begin } = await setup();
    let asked = 0;
    const allow = () => (asked++, true);
    await begin({ allow });
    await begin({ allow });
    await begin({ allow, text: 'outro' });
    await begin({ allow, conversationId: OTHER_KEY });
    expect(asked).toBe(1);
  });

  describe('falha e repetição', () => {
    it('failed reenvia uma vez, condicionado ao estado', async () => {
      const { storage, begin, outgoing } = await setup();
      const first = await begin();
      if (first.outcome !== 'started') throw new Error('esperado started');
      await storage.inbox.failSend(first.id, 'failed', 'REJECTED');
      expect((await outgoing())[0]).toMatchObject({ send_state: 'failed', send_error: 'REJECTED' });
      const lock = await t.holder();
      await lock.client.query('SELECT 1 FROM connection FOR UPDATE');
      const both = Promise.all([begin(), begin()]);
      await t.blocked(2);
      await lock.release();
      expect((await both).map((item) => item.outcome).sort()).toEqual(['existing', 'started']);
      expect(await outgoing()).toHaveLength(1);
      expect((await outgoing())[0]).toMatchObject({ send_state: 'sending', send_error: null });
    });

    it('failSend só altera linha sending', async () => {
      const { storage, begin, outgoing } = await setup();
      const first = await begin();
      if (first.outcome !== 'started') throw new Error('esperado started');
      await storage.inbox.finishSend({ id: first.id, linkName: LINK, externalId: 'ext-1' });
      await storage.inbox.failSend(first.id, 'failed', 'REJECTED');
      expect((await outgoing())[0]).toMatchObject({ send_state: 'sent', send_error: null });
    });
  });

  describe('confirmação e aviso', () => {
    it('finishSend grava sent e o identificador', async () => {
      const { storage, begin, outgoing } = await setup();
      const first = await begin();
      if (first.outcome !== 'started') throw new Error('esperado started');
      expect(await storage.inbox.finishSend({ id: first.id, linkName: LINK, externalId: 'ext-1' })).toBe('sent');
      expect((await outgoing())[0]).toMatchObject({ send_state: 'sent', external_id: 'ext-1', origin: 'platform' });
    });

    it('aviso fromMe já guardado funde numa linha só', async () => {
      const { storage, begin, outgoing, notice } = await setup();
      const first = await begin();
      if (first.outcome !== 'started') throw new Error('esperado started');
      expect((await notice('ext-1')).stored).toBe(true);
      expect(await outgoing()).toHaveLength(2);
      expect(await t.count('message')).toBe(3);
      expect(await storage.inbox.finishSend({ id: first.id, linkName: LINK, externalId: 'ext-1' })).toBe('sent');
      const rows = await outgoing();
      expect(rows).toHaveLength(1);
      expect(await t.count('message')).toBe(2);
      expect(rows[0]).toMatchObject({ origin: 'platform', external_id: 'ext-1', send_state: 'sent', send_key: KEY });
    });

    it('aviso depois da confirmação não duplica nem conta', async () => {
      const { storage, begin, outgoing, notice } = await setup();
      const first = await begin();
      if (first.outcome !== 'started') throw new Error('esperado started');
      await storage.inbox.finishSend({ id: first.id, linkName: LINK, externalId: 'ext-1' });
      expect(await notice('ext-1')).toEqual({ counted: false, stored: false, repeated: true });
      expect(await outgoing()).toHaveLength(1);
    });

    it('selo mudado antes da confirmação apaga a linha', async () => {
      const { storage, begin, outgoing } = await setup();
      const first = await begin();
      if (first.outcome !== 'started') throw new Error('esperado started');
      await t.rows('UPDATE connection SET seal = seal + 1');
      expect(await storage.inbox.finishSend({ id: first.id, linkName: LINK, externalId: 'ext-1' })).toBe('dropped');
      expect(await outgoing()).toHaveLength(0);
    });

    it('vínculo substituído antes da confirmação apaga a linha', async () => {
      const { storage, begin, outgoing } = await setup();
      const first = await begin();
      if (first.outcome !== 'started') throw new Error('esperado started');
      await t.rows(`UPDATE connection SET link_name = 'wa-${'b'.repeat(32)}'`);
      expect(await storage.inbox.finishSend({ id: first.id, linkName: LINK, externalId: 'ext-1' })).toBe('dropped');
      expect(await outgoing()).toHaveLength(0);
    });

    it('linha já apagada: dropped', async () => {
      const { storage } = await setup();
      expect(await storage.inbox.finishSend({ id: KEY, linkName: LINK, externalId: 'ext-1' })).toBe('dropped');
    });
  });

  describe('adoção pelo aviso', () => {
    async function unconfirmed(setupResult: Awaited<ReturnType<typeof setup>>, key: string, now: Date) {
      const result = await setupResult.begin({ key, now });
      if (result.outcome !== 'started') throw new Error('esperado started');
      await setupResult.storage.inbox.failSend(result.id, 'unconfirmed', null);
      return result.id;
    }

    it('texto igual adota a unconfirmed mais antiga de até 10 minutos', async () => {
      const ctx = await setup();
      const older = await unconfirmed(ctx, KEY, later(3 * MINUTE));
      await unconfirmed(ctx, OTHER_KEY, later(4 * MINUTE));
      const result = await ctx.notice('ext-9', {}, later(8 * MINUTE));
      expect(result).toMatchObject({ counted: true, stored: true });
      const rows = await ctx.outgoing();
      expect(rows).toHaveLength(2);
      expect(rows.find((row) => row.id === older)).toMatchObject({
        external_id: 'ext-9',
        send_state: 'sent',
        origin: 'platform',
      });
      expect(rows.filter((row) => row.send_state === 'unconfirmed')).toHaveLength(1);
    });

    it('texto diferente, mais de 10 minutos ou outra conversa não adotam', async () => {
      const ctx = await setup();
      await unconfirmed(ctx, KEY, later(3 * MINUTE));
      await ctx.notice('ext-1', { text: 'outro texto' }, later(5 * MINUTE));
      await ctx.notice('ext-2', {}, later(14 * MINUTE));
      await ctx.notice('ext-3', { chat: { kind: 'direct', number: '5511988880000', name: null } }, later(5 * MINUTE));
      const rows = await ctx.outgoing();
      expect(rows.filter((row) => row.origin === 'platform')).toHaveLength(1);
      expect(rows.find((row) => row.origin === 'platform')).toMatchObject({ send_state: 'unconfirmed', external_id: null });
      expect(rows.filter((row) => row.origin === 'phone')).toHaveLength(3);
    });

    it('aviso repetido depois da adoção não conta nem duplica', async () => {
      const ctx = await setup();
      await unconfirmed(ctx, KEY, later(3 * MINUTE));
      await ctx.notice('ext-9', {}, later(5 * MINUTE));
      expect(await ctx.notice('ext-9', {}, later(6 * MINUTE))).toEqual({ counted: false, stored: false, repeated: true });
      expect(await ctx.outgoing()).toHaveLength(1);
    });
  });

  describe('chave de envio', () => {
    it('some ao vencer 24 horas e uma chave repetida cria linha nova', async () => {
      const { storage, begin, outgoing } = await setup();
      await begin();
      await storage.inbox.purge(new Date(sent.getTime() + 23 * HOUR));
      expect((await outgoing())[0]?.send_key).toBe(KEY);
      await storage.inbox.purge(new Date(sent.getTime() + 25 * HOUR));
      const [row] = await outgoing();
      expect(row).toMatchObject({ send_key: null });
      expect((await begin({ now: new Date(sent.getTime() + 25 * HOUR) })).outcome).toBe('started');
    });

    it('some ao apagar tudo', async () => {
      const { storage, begin, outgoing, owner, access } = await setup();
      await begin();
      expect(await storage.inbox.erase(owner.id, access, later(5 * MINUTE))).toBe(true);
      await storage.inbox.purge(later(6 * MINUTE));
      expect(await outgoing()).toHaveLength(0);
      expect(await t.rows('SELECT send_key FROM message WHERE send_key IS NOT NULL')).toHaveLength(0);
    });

    it('linha sending esquecida passa a unconfirmed', async () => {
      const { storage, begin, outgoing } = await setup();
      await begin();
      await storage.inbox.purge(new Date(sent.getTime() + 5 * MINUTE));
      expect((await outgoing())[0]?.send_state).toBe('sending');
      await storage.inbox.purge(new Date(sent.getTime() + 11 * MINUTE));
      expect((await outgoing())[0]?.send_state).toBe('unconfirmed');
    });
  });

  it('a mensagem enviada aparece na conversa com o estado do envio', async () => {
    const { storage, begin, owner, conversation } = await setup();
    await begin();
    const page = await storage.inbox.messages(owner.id, conversation.id, PAGE, later(5 * MINUTE));
    expect(page?.items[0]).toMatchObject({ origin: 'platform', text: TEXT, send: { state: 'sending' } });
    expect(NOW.getTime()).toBeLessThan(sent.getTime());
  });
});
