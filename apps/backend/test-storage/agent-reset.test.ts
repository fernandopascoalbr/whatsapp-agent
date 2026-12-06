// Redefinição de senha por outra pessoa e tokens de IA no PostgreSQL real (T023; FR-003, US1.5).
import { describe, expect, it } from 'vitest';
import { tokenHash } from '../src/features/accounts/index.js';
import type { StoredAccount } from '../src/storage/accounts.js';
import { account } from './inbox-harness.js';
import { HOUR, later, NOW, Pauses, useAgent } from './agent-harness.js';

const KEY = Buffer.alloc(32, 1);
const NEXT = 'scrypt$sintetico$2';
const STAGES = ['seal:locked', 'reset:credentials-deleted', 'reset:agent-disabled', 'seal:before-commit'];

describe('redefinição de senha e tokens de IA', () => {
  const t = useAgent('agent-reset');

  async function setup(pauses?: Pauses) {
    const storage = await t.prepared(pauses);
    const s = await t.scenario(storage, { mode: 'approval' });
    const boss = account({ name: 'sentinela.chefe', role: 'administrator' });
    expect(await storage.accounts.create(boss)).toBe('created');
    const chief = (await storage.accounts.findByName(boss.name)) as StoredAccount;
    const requester = tokenHash('acesso-sintetico-chefe');
    expect(await storage.accounts.openAccess(chief.id, chief.passwordHash, requester, NOW, later(8 * HOUR))).toBe(true);
    await storage.agent.gate.beginCall(s.runId, NOW);
    await storage.agent.gate.finishCall(s.runId, { ok: true, text: 'rascunho sintetico' }, NOW);
    const reset = () =>
      storage.accounts.replacePassword(s.accountId, NEXT, true, KEY, { token: requester, now: NOW, sealAt: later(60_000) });
    const snapshot = async () => ({
      credentials: await t.count('ai_credential'),
      agent: (await t.rows('SELECT enabled, rule_version FROM agent'))[0],
      run: await s.state(),
      connection: (await t.rows('SELECT seal FROM connection WHERE id = $1', [s.connectionId]))[0],
      password: (await t.rows('SELECT password_hash FROM account WHERE id = $1', [s.accountId]))[0]?.password_hash,
    });
    return { storage, s, reset, snapshot };
  }

  it('remove os tokens, desliga o agente, torna rascunhos obsoletos e sela, tudo junto com a senha', async () => {
    const { reset, snapshot } = await setup();
    const before = await snapshot();
    expect(before).toMatchObject({ credentials: 1, agent: { enabled: true }, run: { state: 'draft' } });
    expect(await reset()).toBe(true);
    expect(await snapshot()).toMatchObject({
      credentials: 0,
      agent: { enabled: false, rule_version: 1 },
      run: { state: 'obsolete', reason: 'off' },
      connection: { seal: 1 },
      password: NEXT,
    });
  });

  it.each(STAGES)('falha injetada em %s desfaz tudo', async (stage) => {
    const pauses = new Pauses();
    const { reset, snapshot } = await setup(pauses);
    const before = await snapshot();
    pauses.failAt = stage;
    await expect(reset()).rejects.toThrow();
    pauses.failAt = undefined;
    expect(await snapshot()).toEqual(before);
  });

  it('recuperação sem quem pede e troca da própria senha não removem nada', async () => {
    const { storage, s, snapshot } = await setup();
    const before = await snapshot();
    expect(await storage.accounts.replacePassword(s.accountId, NEXT, false, KEY)).toBe(true);
    expect(await snapshot()).toEqual({ ...before, password: NEXT });
    const access = tokenHash('acesso-proprio');
    await storage.accounts.openAccess(s.accountId, NEXT, access, NOW, later(HOUR));
    expect(await storage.accounts.changePassword(s.accountId, NEXT, 'scrypt$sintetico$3', access, NOW)).toBe(true);
    expect(await snapshot()).toEqual({ ...before, password: 'scrypt$sintetico$3' });
  });

  it('acesso de quem pede inválido: nada é removido', async () => {
    const { storage, s, snapshot } = await setup();
    const before = await snapshot();
    expect(
      await storage.accounts.replacePassword(s.accountId, NEXT, true, KEY, {
        token: tokenHash('acesso-inexistente'), now: NOW, sealAt: NOW,
      }),
    ).toBe(false);
    expect(await snapshot()).toEqual(before);
  });
});
