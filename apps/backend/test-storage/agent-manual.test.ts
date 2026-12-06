// Contatos de resposta manual no PostgreSQL real (T026; FR-013, R7, US6.1, US6.3, US6.4). Dados sintéticos.
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { later, NOW, useAgent } from './agent-harness.js';

const PAGE = { limit: 50 };
const MISSING = '3f2b8c1e-6a4d-4b7e-9c10-0a1b2c3d4e5f';

describe('contato manual', () => {
  const t = useAgent('agent-manual');

  async function setup() {
    const storage = await t.prepared();
    const s = await t.scenario(storage);
    const contactId = (await t.rows('SELECT id FROM contact WHERE connection_id = $1', [s.connectionId]))[0]
      ?.id as string;
    const mark = (id = contactId, manual = true, access = s.access) =>
      storage.agent.setManual(s.accountId, id, manual, access, NOW);
    const version = async () =>
      Number((await t.rows('SELECT rule_version FROM agent WHERE connection_id = $1', [s.connectionId]))[0]?.rule_version);
    const marks = () => t.rows('SELECT number FROM contact_mark WHERE connection_id = $1', [s.connectionId]);
    return { storage, s, contactId, mark, version, marks };
  }

  it('marca e desmarca de forma idempotente, mudando a regra só quando a marca muda', async () => {
    const { storage, s, mark, version, marks } = await setup();
    expect(await mark()).toBe('saved');
    expect(await version()).toBe(1);
    expect(await mark()).toBe('saved');
    expect(await version()).toBe(1);
    expect(await marks()).toEqual([{ number: s.number }]);
    expect(await mark(undefined, false)).toBe('saved');
    expect(await mark(undefined, false)).toBe('saved');
    expect(await version()).toBe(2);
    expect(await marks()).toEqual([]);
    expect((await storage.inbox.contacts(s.accountId, PAGE, NOW)).items[0]).toMatchObject({ manual: false });
  });

  it('as leituras mostram manual e o filtro devolve só os marcados', async () => {
    const { storage, s, mark } = await setup();
    expect((await storage.inbox.contacts(s.accountId, PAGE, NOW, true)).items).toEqual([]);
    await mark();
    const contacts = await storage.inbox.contacts(s.accountId, PAGE, NOW);
    expect(contacts.items).toMatchObject([{ number: s.number, manual: true }]);
    expect((await storage.inbox.contacts(s.accountId, PAGE, NOW, true)).items).toHaveLength(1);
    expect((await storage.inbox.conversations(s.accountId, PAGE, NOW)).items[0]).toMatchObject({ kind: 'direct', manual: true });
  });

  it('grupo, inexistente e contato de outra conta são absent, sem marca e sem mudar a regra', async () => {
    const { storage, s, mark, version, marks } = await setup();
    const other = await t.linked(storage, { name: `wa-${'b'.repeat(32)}`, owner: 'sentinela.outra' });
    const otherConnection = (await t.rows('SELECT id FROM connection WHERE account_id = $1', [other.owner.id]))[0]?.id;
    const foreign = randomUUID();
    await t.admin().query(
      'INSERT INTO contact (id, connection_id, seal, number, created_at) VALUES ($1, $2, 0, $3, $4)',
      [foreign, otherConnection, '5511999990077', NOW],
    );
    await t.admin().query(
      `INSERT INTO conversation (id, connection_id, seal, kind, contact_id, last_at) VALUES ($1, $2, 0, 'direct', $3, $4)`,
      [randomUUID(), otherConnection, foreign, NOW],
    );
    const group = await s.conversation({ group: true });
    for (const id of [MISSING, foreign, group]) {
      expect(await mark(id)).toBe('absent');
      expect(await mark(id, false)).toBe('absent');
    }
    expect(await marks()).toEqual([]);
    expect(await version()).toBe(0);
    expect(await storage.agent.setManual(s.accountId, foreign, true, other.access, NOW)).toBe('absent');
  });

  it('acesso encerrado: denied, nada muda', async () => {
    const { mark, marks } = await setup();
    expect(await mark(undefined, true, Buffer.from('acesso-que-nao-existe'))).toBe('denied');
    expect(await marks()).toEqual([]);
  });

  it('vale da próxima avaliação: a execução em espera é ignorada com motivo manual', async () => {
    const { storage, s, mark } = await setup();
    await mark();
    expect(await storage.agent.gate.beginCall(s.runId, NOW)).toEqual({ outcome: 'ignored', reason: 'manual' });
  });

  it('sobrevive à selagem e vale para o contato novo do mesmo número; sem marca no selo antigo não vale', async () => {
    const { storage, s, mark, marks } = await setup();
    await mark();
    await t.admin().query('UPDATE connection SET seal = seal + 1 WHERE id = $1', [s.connectionId]);
    expect(await marks()).toEqual([{ number: s.number }]);
    // O contato antigo some da leitura (selo); o novo, de outro selo, nasce já manual.
    expect((await storage.inbox.contacts(s.accountId, PAGE, NOW)).items).toEqual([]);
    const contact = randomUUID();
    await t.admin().query('INSERT INTO contact (id, connection_id, seal, number, created_at) VALUES ($1, $2, 1, $3, $4)', [
      contact, s.connectionId, s.number, NOW,
    ]);
    await t.admin().query(
      `INSERT INTO conversation (id, connection_id, seal, kind, contact_id, last_at) VALUES ($1, $2, 1, 'direct', $3, $4)`,
      [randomUUID(), s.connectionId, contact, later(1000)],
    );
    expect((await storage.inbox.contacts(s.accountId, PAGE, later(2000))).items).toMatchObject([
      { id: contact, manual: true },
    ]);
    expect(await mark(contact, false)).toBe('saved');
    expect(await marks()).toEqual([]);
  });
});
