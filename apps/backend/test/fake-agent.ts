// Armazenamento do agente e provedor simulados, em memória (T014). As regras de FR-005 são testadas no
// PostgreSQL real; aqui `blocked` faz o papel de "a regra proíbe". Somente dados sintéticos.
import { randomUUID } from 'node:crypto';
import {
  AGENT_NOTICE_VERSION,
  type AgentConfig,
  type AgentCredentialStore,
  type AgentMode,
  type AgentSettingsStore,
  type AiProvider,
  type ConfigResult,
  type StoredCredential,
  type WindowRange,
  type AgentRunReason,
  type AgentRunState,
  type AgentStore,
  type BeginCallResult,
  type BeginDispatchResult,
  type CallFailure,
  type CallOutcome,
  type CallStart,
  type DraftItem,
  type FinishCallResult,
  INTERRUPTED_MS,
  type Page,
  type Paged,
  type RunItem,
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
  conversationId: string;
  createdAt: Date;
}

/** Página por (horário, id) decrescente, como as leituras do PostgreSQL. */
function slice<T extends { id: string }>(rows: T[], page: Page, at: (row: T) => Date): Paged<T> {
  const sorted = [...rows].sort((a, b) => at(b).getTime() - at(a).getTime() || (a.id < b.id ? 1 : -1));
  const after = page.before
    ? sorted.filter((row) => {
        const t = at(row).getTime();
        const c = page.before!.at.getTime();
        return t < c || (t === c && row.id < page.before!.id);
      })
    : sorted;
  const items = after.slice(0, page.limit);
  const last = items[items.length - 1];
  return { items, next: after.length > page.limit && last ? { at: at(last), id: last.id } : null };
}

const ALL_DAY: WindowRange[][] = Array.from({ length: 7 }, () => [{ start: 0, end: 1440 }]);

/** Credenciais e configuração em memória, com as mesmas condições do repositório PostgreSQL. */
export class FakeAgentSettings implements AgentCredentialStore {
  readonly credentialRows = new Map<string, Map<AiProvider, StoredCredential>>();
  readonly configs = new Map<string, AgentConfig>();
  /** Rascunhos tornados obsoletos e versões de regra incrementadas, por conta. */
  readonly obsoleted: { accountId: string; reason: string }[] = [];
  draftCount = 0;
  /** Acesso válido e coleta vigente da conta: ligados à conta e à conexão falsas por `FakeStorage`. */
  isValid: (access: Buffer, now: Date) => boolean = () => true;
  collecting: (accountId: string) => boolean = () => true;

  private tokens(accountId: string) {
    let map = this.credentialRows.get(accountId);
    if (!map) this.credentialRows.set(accountId, (map = new Map()));
    return map;
  }

  private bump(config: AgentConfig, accountId: string, reason?: string) {
    config.ruleVersion += 1;
    if (reason) this.obsoleted.push({ accountId, reason });
  }

  private config(accountId: string): AgentConfig {
    let config = this.configs.get(accountId);
    if (!config) {
      config = {
        connectionId: `conexao-${accountId}`, enabled: false, pausedReason: null, provider: null, model: null,
        mode: 'approval', prompt: null, timezone: 'UTC', windows: ALL_DAY, acceptedVersion: null,
        acceptedAt: null, activeFrom: null, ruleVersion: 0, updatedAt: new Date(0),
      };
      this.configs.set(accountId, config);
    }
    return config;
  }

  async list(accountId: string) {
    return [...this.tokens(accountId).values()];
  }
  async find(accountId: string, provider: AiProvider) {
    return this.tokens(accountId).get(provider)?.secret;
  }
  async save(accountId: string, provider: AiProvider, secret: Buffer, mask: string, access: Buffer, now: Date) {
    if (!this.isValid(access, now)) return false;
    this.tokens(accountId).set(provider, { provider, mask, secret });
    return true;
  }
  async remove(accountId: string, provider: AiProvider, access: Buffer, now: Date) {
    if (!this.isValid(access, now)) return false;
    this.tokens(accountId).delete(provider);
    const config = this.configs.get(accountId);
    if (config?.provider === provider) {
      config.enabled = false;
      this.bump(config, accountId, 'no_token');
    }
    return true;
  }
  async markUnreadable(accountId: string, provider: AiProvider) {
    const config = this.configs.get(accountId);
    if (config?.provider === provider && config.pausedReason === null) {
      config.pausedReason = 'token_unreadable';
      this.bump(config, accountId, 'paused');
    }
  }
  /** Redefinição por outra pessoa (FR-003). */
  reset(accountId: string) {
    this.credentialRows.delete(accountId);
    const config = this.configs.get(accountId);
    if (config) {
      config.enabled = false;
      this.bump(config, accountId, 'off');
    }
  }

  async settings(accountId: string) {
    return {
      config: this.configs.get(accountId) ?? null,
      collecting: this.collecting(accountId),
      tokens: [...this.tokens(accountId).keys()],
      pendingCount: this.draftCount,
    };
  }
  /** Linha sem aceite criada ao salvar a configuração antes de aceitar. */
  async accept_(accountId: string): Promise<AgentConfig> {
    return this.config(accountId);
  }
  bumpPublic(config: AgentConfig, accountId: string, reason?: string) {
    this.bump(config, accountId, reason);
  }
  async accept(accountId: string, access: Buffer, now: Date) {
    if (!this.isValid(access, now)) return false;
    const config = this.config(accountId);
    if (config.acceptedVersion !== AGENT_NOTICE_VERSION) {
      config.acceptedVersion = AGENT_NOTICE_VERSION;
      config.acceptedAt = now;
    }
    this.bump(config, accountId);
    return true;
  }
  async resume(accountId: string, access: Buffer, now: Date): Promise<ConfigResult> {
    if (!this.isValid(access, now)) return 'denied';
    const config = this.configs.get(accountId);
    if (!config?.pausedReason || !config.provider || !this.tokens(accountId).has(config.provider)) return 'not_ready';
    config.pausedReason = null;
    config.activeFrom = now;
    this.bump(config, accountId);
    return 'saved';
  }
}

export class FakeAgentStore implements AgentStore {
  private readonly settings = new FakeAgentSettings();
  readonly credentials: AgentCredentialStore = this.settings;
  readonly config: AgentSettingsStore = {
    settings: (id) => this.settings.settings(id),
    accept: (id, access, now) => this.settings.accept(id, access, now),
    resume: (id, access, now) => this.settings.resume(id, access, now),
    save: async (accountId, input, access, now) => {
      const s = this.settings;
      if (!s.isValid(access, now)) return 'denied';
      const before = s.configs.get(accountId);
      const has = s.credentialRows.get(accountId)?.has(input.provider) ?? false;
      if (input.enabled && (!s.collecting(accountId) || before?.acceptedVersion !== AGENT_NOTICE_VERSION || !has)) {
        return 'not_ready';
      }
      const config = s.configs.get(accountId) ?? (await s.accept_(accountId));
      const changed = before?.provider != null && before.provider !== input.provider;
      if (input.enabled && (!config.enabled || changed)) config.activeFrom = now;
      const wasEnabled = config.enabled;
      Object.assign(config, input, { updatedAt: now });
      s.bumpPublic(config, accountId, wasEnabled && !input.enabled ? 'off' : changed ? 'rule_changed' : undefined);
      return 'saved';
    },
  };
  /** Marcas de contato manual: `conta|número`. */
  readonly marks = new Set<string>();
  /** Contato de conversa individual da conta (o armazenamento falso liga isto à caixa de entrada). */
  contactOf: (accountId: string, contactId: string, now: Date) => { number: string } | undefined = () => undefined;

  async setManual(accountId: string, contactId: string, manual: boolean, access: Buffer, now: Date) {
    if (!this.settings.isValid(access, now)) return 'denied' as const;
    const found = this.contactOf(accountId, contactId, now);
    if (!found) return 'absent' as const;
    const key = `${accountId}|${found.number}`;
    const had = this.marks.has(key);
    if (manual) this.marks.add(key);
    else this.marks.delete(key);
    const config = this.settings.configs.get(accountId);
    if (had !== manual && config) this.settings.bumpPublic(config, accountId);
    return 'saved' as const;
  }

  async listDrafts(accountId: string, page: Page, now: Date): Promise<Paged<DraftItem>> {
    const rows = [...this.runs.values()]
      .filter((r) => r.accountId === accountId && r.state === 'draft' && (r.draftExpiresAt?.getTime() ?? 0) > now.getTime())
      .map((r): DraftItem => ({ id: r.id, conversationId: r.conversationId, text: r.draftText ?? '', createdAt: r.createdAt, expiresAt: r.draftExpiresAt as Date }));
    return slice(rows, page, (r) => r.createdAt);
  }

  async listRuns(accountId: string, page: Page): Promise<Paged<RunItem>> {
    const rows = [...this.runs.values()]
      .filter((r) => r.accountId === accountId)
      .map((r): RunItem => ({ id: r.id, conversationId: r.conversationId, state: r.state, reason: r.reason, mode: r.mode, at: r.createdAt }));
    return slice(rows, page, (r) => r.at);
  }

  async reject(accountId: string, runId: string, access: Buffer, now: Date) {
    if (!this.settings.isValid(access, now)) return 'denied' as const;
    const run = this.runs.get(runId);
    if (!run || run.accountId !== accountId) return 'absent' as const;
    if (run.state !== 'draft') return 'unavailable' as const;
    if ((run.draftExpiresAt?.getTime() ?? 0) <= now.getTime()) {
      this.set(run, 'expired');
      return 'unavailable' as const;
    }
    this.set(run, 'rejected', 'user');
    return 'rejected' as const;
  }

  /** Controles dos testes de configuração. */
  get fake(): FakeAgentSettings {
    return this.settings;
  }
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
      conversationId: 'conversa-sintetica',
      createdAt: changes.dueAt,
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
        conversationId: run.conversationId,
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
        conversationId: run.conversationId,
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
