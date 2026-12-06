// Registro de execuções e contador de pendentes (T029; FR-016, US7.1). Armazenamento falso; a leitura com
// selo vigente e a retenção são provadas no PostgreSQL real. Dados sintéticos.
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AgentApp } from './agent-app.js';
import type { FakeRun } from './fake-agent.js';

const t = new AgentApp();
afterAll(() => t.stop());
const NOW = new Date('2026-01-01T12:00:00.000Z');

describe('registro do agente', () => {
  let ana: string;
  let bia: string;
  beforeEach(async () => {
    await t.start();
    ana = await t.signIn({ name: 'sentinela.ana', role: 'common' });
    bia = await t.signIn({ name: 'sentinela.bia', role: 'common' });
  });
  afterEach(() => t.close());

  const add = (changes: Partial<FakeRun>) =>
    t.storage.agent.add({ dueAt: NOW, accountId: 'id-sentinela.ana', ...changes });
  const runs = (query = '', cookie = ana) => t.call('get', `/api/agent/runs${query}`, cookie);

  it('lista o resultado por gatilho, sem texto, das mais novas, com cursor', async () => {
    const states: [FakeRun['state'], FakeRun['reason']][] = [
      ['sent', null], ['draft', null], ['ignored', 'out_of_window'], ['failed', 'quota'],
      ['rejected', 'user'], ['expired', null], ['obsolete', 'owner_replied'], ['waiting', null],
    ];
    const rows = states.map(([state, reason], n) =>
      add({ state, reason, draftText: 'SENTINELA-texto', createdAt: new Date(NOW.getTime() + n * 1000) }),
    );
    add({ accountId: 'id-sentinela.bia', state: 'sent' });
    const first = await runs('?limit=3');
    expect(first.status).toBe(200);
    expect(first.body.items.map((item: { id: string }) => item.id)).toEqual(
      [rows[7]!, rows[6]!, rows[5]!].map((row) => row.id),
    );
    expect(first.body.items[1]).toMatchObject({ state: 'obsolete', reason: 'owner_replied', mode: 'automatic' });
    const rest = await runs(`?limit=100&before=${first.body.next}`);
    expect(rest.body.items).toHaveLength(5);
    expect(rest.body.next).toBeNull();
    expect(first.text + rest.text).not.toContain('SENTINELA-texto');
    expect(Object.keys(first.body.items[0]).sort()).toEqual(['at', 'conversationId', 'id', 'mode', 'reason', 'state']);
    expect((await runs('', bia)).body.items).toHaveLength(1);
  });

  it('parâmetros inválidos são 400 e sem sessão 401', async () => {
    expect((await runs('?limit=abc')).status).toBe(400);
    expect((await runs('?before=%%%')).status).toBe(400);
    expect((await runs('', 'sessao=invalida')).status).toBe(401);
  });

  it('o contador pendingCount da visão geral acompanha os rascunhos', async () => {
    t.storage.agent.fake.draftCount = 2;
    expect((await t.call('get', '/api/agent', ana)).body.pendingCount).toBe(2);
  });
});
