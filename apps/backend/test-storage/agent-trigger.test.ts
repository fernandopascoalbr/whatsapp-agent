// Gatilho na coleta (T012; FR-007, US3.2, US3.3, US2.5, US2.7), no PostgreSQL real. Somente dados sintéticos.
import { describe, expect, it } from 'vitest';
import { direct, later, LINK, useAgent } from './agent-harness.js';

const EVENT = 'messages.upsert';
const SECOND = 1000;

describe('gatilho na coleta', () => {
  const t = useAgent('agent-trigger');

  it('texto de contato em conversa individual com agente ligado: execução waiting, prazo +10 s', async () => {
    const storage = await t.prepared();
    const a = await t.armed(storage, 'approval');
    const arrival = later(60 * SECOND);
    expect(await storage.recordNotice(LINK, EVENT, false, direct('m1'), arrival)).toMatchObject({ stored: true });
    const [run] = await a.runs();
    expect(run).toMatchObject({ state: 'waiting', mode: 'approval' });
    expect((run?.due_at as Date).getTime()).toBe(arrival.getTime() + 10 * SECOND);
  });

  it('imagem com legenda é gatilho; imagem sem legenda não', async () => {
    const storage = await t.prepared();
    const a = await t.armed(storage);
    const image = { kind: 'image' as const, mediaBytes: 10, image: { reason: 'too_large' as never } };
    await storage.recordNotice(LINK, EVENT, false, direct('m1', { ...image, text: null }), later(60 * SECOND));
    expect(await a.runs()).toHaveLength(0);
    await storage.recordNotice(LINK, EVENT, false, direct('m2', { ...image, text: 'legenda sintetica' }), later(61 * SECOND));
    expect(await a.runs()).toHaveLength(1);
  });

  it('três mensagens em 10 s: uma só execução, gatilho na última, prazo empurrado', async () => {
    const storage = await t.prepared();
    const a = await t.armed(storage);
    for (const [i, id] of ['m1', 'm2', 'm3'].entries()) {
      await storage.recordNotice(LINK, EVENT, false, direct(id), later((60 + i * 3) * SECOND));
    }
    const runs = await a.runs();
    expect(runs).toHaveLength(1);
    const last = (await t.rows("SELECT id FROM message WHERE external_id = 'm3'"))[0]?.id;
    expect(runs[0]).toMatchObject({ state: 'waiting', trigger_message_id: last });
    expect((runs[0]?.due_at as Date).getTime()).toBe(later(66 * SECOND).getTime() + 10 * SECOND);
  });

  it('depois de a execução sair de waiting, nova mensagem cria outra', async () => {
    const storage = await t.prepared();
    const a = await t.armed(storage);
    await storage.recordNotice(LINK, EVENT, false, direct('m1'), later(60 * SECOND));
    await t.admin().query("UPDATE agent_run SET state = 'sent'");
    await storage.recordNotice(LINK, EVENT, false, direct('m2'), later(120 * SECOND));
    expect((await a.runs()).map((r) => r.state)).toEqual(['sent', 'waiting']);
  });

  it('grupo, fromMe, agente desligado e conexão sem agente: nada', async () => {
    const storage = await t.prepared();
    const a = await t.armed(storage);
    const group = { chat: { kind: 'group' as const, jid: 'g@g.us', authorNumber: '5511999990002', authorName: null } };
    await storage.recordNotice(LINK, EVENT, false, direct('g1', group), later(60 * SECOND));
    await storage.recordNotice(LINK, EVENT, false, direct('f1', { fromMe: true }), later(61 * SECOND));
    expect(await a.runs()).toHaveLength(0);
    await t.admin().query('UPDATE agent SET enabled = false');
    await storage.recordNotice(LINK, EVENT, false, direct('m1'), later(62 * SECOND));
    expect(await a.runs()).toHaveLength(0);
    await t.admin().query('DELETE FROM agent');
    await storage.recordNotice(LINK, EVENT, false, direct('m2'), later(63 * SECOND));
    expect(await a.runs()).toHaveLength(0);
  });

  it('não texto (áudio): nada', async () => {
    const storage = await t.prepared();
    const a = await t.armed(storage);
    await storage.recordNotice(LINK, EVENT, false, direct('a1', { kind: 'audio' as never, text: null }), later(60 * SECOND));
    expect(await a.runs()).toHaveLength(0);
  });

  it('reprocessar o mesmo aviso não duplica nem empurra o prazo', async () => {
    const storage = await t.prepared();
    const a = await t.armed(storage);
    await storage.recordNotice(LINK, EVENT, false, direct('m1'), later(60 * SECOND));
    const before = await a.runs();
    expect(await storage.recordNotice(LINK, EVENT, false, direct('m1'), later(65 * SECOND))).toMatchObject({ repeated: true });
    expect(await a.runs()).toEqual(before);
  });

  it('mensagem anterior ao marco de ativação: a execução nasce e beginCall a ignora (before_activation)', async () => {
    const storage = await t.prepared();
    const a = await t.armed(storage);
    await t.admin().query('UPDATE agent SET active_from = $1', [later(3600 * SECOND)]);
    await storage.recordNotice(LINK, EVENT, false, direct('m1'), later(60 * SECOND));
    const [run] = await a.runs();
    expect(await storage.agent.gate.beginCall(run?.id as string, later(3700 * SECOND))).toEqual({
      outcome: 'ignored',
      reason: 'before_activation',
    });
  });
});
