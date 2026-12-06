/** Armazenamento do agente: o serializador agora; credenciais, configuração e registro nas fases seguintes. */
import type { AgentStore } from './agent.js';
import { agentGate } from './agent-gate-repository.js';
import type { Hooks } from './inbox.js';
import type { Use } from './transaction.js';

export const agentStore = (use: Use, hooks: () => Hooks | undefined): AgentStore => ({
  gate: agentGate(use, hooks),
});
