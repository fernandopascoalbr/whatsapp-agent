// O executor do agente existe no aplicativo e liga com o armazenamento (pendência da T016).
import { afterAll, describe, expect, it } from 'vitest';
import { AgentRunner } from '../src/features/agent/index.js';
import { AgentApp } from './agent-app.js';

const t = new AgentApp();
afterAll(() => t.stop());

describe('ligação do executor', () => {
  it('AgentRunner é resolvido, inicia, recupera as chamadas interrompidas e para', async () => {
    await t.start();
    try {
      const runner = t.app.get(AgentRunner);
      const old = t.storage.agent.add({ dueAt: new Date(0), state: 'calling', callStartedAt: new Date(0) });
      await runner.start();
      expect(old.state).toBe('failed');
      expect(old.reason).toBe('interrupted');
      runner.stop();
    } finally {
      await t.close();
    }
  });
});
