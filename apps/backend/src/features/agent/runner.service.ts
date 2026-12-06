// Executor do agente (plan, "Gatilho, agendamento e execução"): a cada 2 s reivindica as execuções
// vencidas e leva cada uma pelas três checagens. Nenhuma decisão de regra mora aqui: tudo passa por
// `AgentStore.gate`; este arquivo só ordena as chamadas e entrega ao provedor e ao envio.
import { Injectable } from '@nestjs/common';
import { log } from '../../shared/log.js';
import {
  type AgentStore,
  type CallOutcome,
  type CallStart,
  type DispatchStart,
  StorageUnavailableError,
} from '../../storage/index.js';

export const RUNNER_INTERVAL_MS = 2000;
const BATCH = 20;

/** Chama o provedor de IA com o contexto da conversa (T020 liga o adaptador real). */
export interface AgentCaller {
  call(start: CallStart): Promise<CallOutcome>;
}

/** Envia o texto de uma execução já decidida (`drafts.service.ts`). */
export interface AgentDispatcher {
  deliver(start: DispatchStart): Promise<'sent' | 'failed'>;
}

export interface RunnerOptions {
  intervalMs?: number;
  clock?: () => Date;
}

@Injectable()
export class AgentRunner {
  private timer: NodeJS.Timeout | undefined;
  /** A recuperação do reinício só vale depois de lida do banco; sem armazenamento, repete na volta seguinte. */
  private recovered = false;
  private readonly active = new Set<string>();
  private readonly intervalMs: number;
  private readonly clock: () => Date;

  constructor(
    private readonly agent: AgentStore,
    private readonly caller: AgentCaller,
    private readonly dispatcher: AgentDispatcher,
    options: RunnerOptions = {},
  ) {
    this.intervalMs = options.intervalMs ?? RUNNER_INTERVAL_MS;
    this.clock = options.clock ?? (() => new Date());
  }

  /** Na subida, recupera as chamadas interrompidas pelo reinício; depois, uma volta a cada intervalo. */
  async start(): Promise<void> {
    if (this.timer) return;
    await this.recover();
    this.timer = setInterval(() => void this.tick(), this.intervalMs);
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  /** Uma volta: expira rascunhos, reivindica as vencidas e processa. Voltas podem se sobrepor sem risco. */
  async tick(): Promise<void> {
    if (!this.recovered) await this.recover();
    await this.guarded(async () => {
      await this.agent.expireDrafts(this.clock());
      const due = await this.agent.claimDue(this.clock(), BATCH);
      await Promise.all(due.filter((id) => !this.active.has(id)).map((id) => this.process(id)));
    });
  }

  /** Beginning-to-end de uma execução: beginCall, provedor, finishCall e, no automático, o envio. */
  async process(runId: string): Promise<void> {
    this.active.add(runId);
    try {
      await this.guarded(async () => {
        const gate = this.agent.gate;
        const begin = await gate.beginCall(runId, this.clock());
        // Regra proíbe ou outro executor já pegou: nenhuma chamada ao provedor.
        if (begin.outcome !== 'call') return;
        let outcome: CallOutcome;
        try {
          outcome = await this.caller.call(begin);
        } catch {
          outcome = { ok: false, reason: 'unavailable' };
        }
        const finish = await gate.finishCall(runId, outcome, this.clock());
        if (finish.outcome !== 'proceed') return;
        const dispatch = await gate.beginDispatch(runId, this.clock());
        if (dispatch.outcome === 'dispatch') await this.dispatcher.deliver(dispatch);
      });
    } finally {
      this.active.delete(runId);
    }
  }

  private async recover(): Promise<void> {
    await this.guarded(async () => {
      await this.agent.recoverInterrupted(this.clock());
      this.recovered = true;
    });
  }

  private async guarded(work: () => Promise<void>): Promise<void> {
    try {
      await work();
    } catch (error) {
      // Sem armazenamento a volta seguinte tenta de novo; nenhum texto da exceção é registrado.
      if (!(error instanceof StorageUnavailableError)) log('unexpectedError');
    }
  }
}
