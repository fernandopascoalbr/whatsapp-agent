// Armazenamento do agente e provedor simulados, em memória (T014). As regras de FR-005 são testadas no
// PostgreSQL real; aqui `blocked` faz o papel de "a regra proíbe". Somente dados sintéticos.
import { randomUUID } from 'node:crypto';
import {
  type AgentMode,
  type AgentRunReason,
  type AgentRunState,
  type AgentStore,
  type BeginCallResult,
  type BeginDispatchResult,
  type CallFailure,
  type CallOutcome,
  type CallStart,
  type FinishCallResult,
  INTERRUPTED_MS,
  type RuleReason,
  STALE_MS,
} from '../src/storage/index.js';

export interface FakeRun {
  id: string;
  accountId: string;
  state: AgentRunState;
  reason: AgentRunReason | null;
  mode: AgentMode;
  dueAt: Date;
  /** Instante da mensagem de gatilho. */
  triggerAt: Date;
  callStartedAt: Date | null;
  draftText: string | null;
  draftExpiresAt: Date | null;
}

export class FakeAgentStore implements AgentStore {
  readonly runs = new Map<string, FakeRun>();
  /** A regra proíbe: `beginCall` grava `ignored` com este motivo. */
  blocked: RuleReason | null = null;
  paused = false;
  /** Chamadas ao serializador, em ordem. */
  readonly calls: string[] = [];

  add(changes: Partial<FakeRun> & Pick<FakeRun, 'dueAt'>): FakeRun {
    const run: FakeRun = {
      id: randomUUID(),
      accountId: 'conta-sintetica',
      state: 'waiting',
      reason: null,
      mode: 'automatic',
      triggerAt: changes.dueAt,
      callStartedAt: null,
      draftText: null,
      draftExpiresAt: null,
      ...changes,
    };
    this.runs.set(run.id, run);
    return run;
  }

  private set(run: FakeRun, state: AgentRunState, reason: AgentRunReason | null = null): void {
    run.state = state;
    run.reason = reason;
  }

  readonly gate = {
    beginCall: async (runId: string, now: Date): Promise<BeginCallResult> => {
      this.calls.push('beginCall');
      const run = this.runs.get(runId);
      if (run?.state !== 'waiting') return { outcome: 'absent' };
      if (this.blocked) {
        this.set(run, 'ignored', this.blocked);
        return { outcome: 'ignored', reason: this.blocked };
      }
      this.set(run, 'calling');
      run.callStartedAt = now;
      const start: CallStart = {
        outcome: 'call',
        ruleVersion: 0,
        accountId: run.accountId,
        connectionId: 'conexao-sintetica',
        conversationId: 'conversa-sintetica',
        triggerMessageId: 'mensagem-sintetica',
        provider: 'anthropic',
        model: null,
        prompt: null,
        mode: run.mode,
      };
      return start;
    },
    finishCall: async (runId: string, result: CallOutcome, now: Date): Promise<FinishCallResult> => {
      this.calls.push('finishCall');
      const run = this.runs.get(runId);
      if (run?.state !== 'calling') return { outcome: 'absent' };
      if (!result.ok) {
        this.set(run, 'failed', result.reason);
        if (result.reason === 'auth') this.paused = true;
        return { outcome: 'failed', reason: result.reason };
      }
      run.draftText = result.text;
      if (run.mode === 'automatic') return { outcome: 'proceed', text: result.text };
      run.draftExpiresAt = new Date(now.getTime() + 24 * 3_600_000);
      this.set(run, 'draft');
      return { outcome: 'draft', expiresAt: run.draftExpiresAt };
    },
    beginDispatch: async (
      runId: string,
      now: Date,
      edited?: string,
      accountId?: string,
    ): Promise<BeginDispatchResult> => {
      this.calls.push('beginDispatch');
      const run = this.runs.get(runId);
      if (!run || (accountId !== undefined && run.accountId !== accountId)) return { outcome: 'absent' };
      if (run.state !== 'calling' && run.state !== 'draft') return { outcome: 'refused' };
      if (run.state === 'draft' && run.draftExpiresAt && run.draftExpiresAt <= now) {
        this.set(run, 'expired');
        return { outcome: 'expired' };
      }
      const changed = run.state === 'draft' && edited !== undefined && edited !== run.draftText;
      this.set(run, 'dispatching');
      return {
        outcome: 'dispatch',
        runId,
        text: changed ? edited : (run.draftText as string),
        origin: changed ? 'platform' : 'agent',
        accountId: run.accountId,
        connectionId: 'conexao-sintetica',
        conversationId: 'conversa-sintetica',
      };
    },
  };

  async claimDue(now: Date, limit: number): Promise<string[]> {
    const due = [...this.runs.values()]
      .filter((run) => run.state === 'waiting' && run.dueAt <= now)
      .sort((a, b) => a.dueAt.getTime() - b.dueAt.getTime())
      .slice(0, limit);
    const ids: string[] = [];
    for (const run of due) {
      if (now.getTime() - run.triggerAt.getTime() > STALE_MS) this.set(run, 'ignored', 'stale');
      else ids.push(run.id);
    }
    return ids;
  }

  async recoverInterrupted(now: Date): Promise<number> {
    let n = 0;
    for (const run of this.runs.values()) {
      if (run.state === 'calling' && run.callStartedAt && now.getTime() - run.callStartedAt.getTime() >= INTERRUPTED_MS) {
        this.set(run, 'failed', 'interrupted');
        n += 1;
      }
    }
    return n;
  }

  async expireDrafts(now: Date): Promise<number> {
    let n = 0;
    for (const run of this.runs.values()) {
      if (run.state === 'draft' && run.draftExpiresAt && run.draftExpiresAt <= now) {
        this.set(run, 'expired');
        n += 1;
      }
    }
    return n;
  }

  async settle(runId: string, outcome: 'sent' | 'failed'): Promise<void> {
    const run = this.runs.get(runId);
    if (run?.state === 'dispatching') this.set(run, outcome, outcome === 'failed' ? 'send_failed' : null);
  }
}

/** Provedor simulado: conta as chamadas e responde o que o teste mandar; nenhuma passa por rede. */
export class FakeAiCaller {
  calls = 0;
  text = 'resposta sintetica do provedor simulado';
  failure: CallFailure | undefined;
  throws = false;
  async call(): Promise<CallOutcome> {
    this.calls += 1;
    if (this.throws) throw new Error('erro inesperado simulado');
    return this.failure ? { ok: false, reason: this.failure } : { ok: true, text: this.text };
  }
}
