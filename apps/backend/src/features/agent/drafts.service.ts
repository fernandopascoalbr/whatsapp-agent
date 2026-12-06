import { Inject, Injectable } from '@nestjs/common';
import { EvolutionClient, IntegrationError } from '../../integrations/evolution/index.js';
import { SendLimiter } from '../../shared/send-limiter.js';
import { type DispatchStart, type MessageItem, type RejectResult, STORAGE, type Storage } from '../../storage/index.js';
import type { AgentDispatcher } from './runner.service.js';

export type ApprovalResult =
  | { outcome: 'sent' | 'failed'; item?: MessageItem; refusal?: 'not_connected' | 'limited' }
  | { outcome: 'cancelled'; reason: string }
  | { outcome: 'obsolete' | 'expired' | 'refused' | 'absent' };

/** Resultado interno do envio: o que a aprovação precisa para responder (item e causa da recusa da 005). */
interface Delivery {
  outcome: 'sent' | 'failed';
  item?: MessageItem;
  refusal?: 'not_connected' | 'limited';
}

/**
 * Envio da resposta do agente e aprovação de rascunho (FR-010, FR-011). Depois de `beginDispatch` o envio
 * é irrevogável e usa o caminho da 005 com a chave de envio = id da execução: repetir não reenvia.
 * Prazos somados da aprovação, em segundos (R9): `beginDispatch` 3,5, vínculo 3,5, estado 5, `beginSend` 3,5,
 * `sendText` 20, `finishSend` 3,5, `settle` 3,5 = 42,5 (o acesso é da guarda da rota), dentro dos 45.
 */
@Injectable()
export class DraftsService implements AgentDispatcher {
  /** Relógio injetável nos testes. */
  clock: () => Date = () => new Date();

  constructor(
    @Inject(STORAGE) private readonly storage: Storage,
    @Inject(EvolutionClient) private readonly evolution: EvolutionClient,
    @Inject(SendLimiter) private readonly limiter: SendLimiter,
  ) {}

  /** Aprova o rascunho, com ou sem edição (1 a 4.096): reconfere as regras e envia uma só vez. */
  async approve(accountId: string, runId: string, edited?: string): Promise<ApprovalResult> {
    if (edited !== undefined && (edited.trim() === '' || edited.includes('\0') || Array.from(edited).length > 4096)) {
      return { outcome: 'refused' };
    }
    const start = await this.storage.agent.gate.beginDispatch(runId, this.clock(), edited, accountId);
    if (start.outcome !== 'dispatch') return start;
    return this.send(start);
  }

  /** Rejeita o rascunho; um segundo clique ou outro estado é indisponível. */
  reject(accountId: string, runId: string, access: Buffer): Promise<RejectResult> {
    return this.storage.agent.reject(accountId, runId, access, this.clock());
  }

  /** Entrega do executor: só o resultado do envio. */
  async deliver(start: DispatchStart): Promise<'sent' | 'failed'> {
    return (await this.send(start)).outcome;
  }

  private async send(start: DispatchStart): Promise<Delivery> {
    const { connections, inbox, agent } = this.storage;
    const settle = async (outcome: 'sent' | 'failed', rest: Omit<Delivery, 'outcome'> = {}): Promise<Delivery> => {
      await agent.settle(start.runId, outcome, this.clock());
      return { outcome, ...rest };
    };
    const refuse = (refusal: NonNullable<Delivery['refusal']>) => settle('failed', { refusal });
    const link = await connections.findLink(start.accountId);
    if (link?.state !== 'linked') return refuse('not_connected');
    try {
      if ((await this.evolution.instanceState(link.name)) !== 'open') return refuse('not_connected');
    } catch (error) {
      if (error instanceof IntegrationError) return refuse('not_connected');
      throw error;
    }
    const begin = await inbox.beginSend({
      accountId: start.accountId,
      conversationId: start.conversationId,
      linkName: link.name,
      key: start.runId,
      text: start.text,
      now: this.clock(),
      origin: start.origin,
      allow: () => this.limiter.allow(start.accountId),
    });
    if (begin.outcome === 'existing') {
      return settle(begin.item.send?.state === 'sent' ? 'sent' : 'failed', { item: begin.item });
    }
    if (begin.outcome === 'limited') return refuse('limited');
    if (begin.outcome === 'not_connected') return refuse('not_connected');
    if (begin.outcome !== 'started') return settle('failed');
    // A integração é acionada uma só vez: quem chegou aqui é o único dono da linha `sending`.
    const result = await this.evolution.sendText(link.name, begin.number, start.text);
    if (result.outcome === 'sent') {
      const done = await inbox.finishSend({ id: begin.id, linkName: link.name, externalId: result.id });
      if (done !== 'sent') return refuse('not_connected');
      return settle('sent', { item: { ...begin.item, send: { state: 'sent' } } });
    }
    const state = result.outcome === 'failed' ? 'failed' : 'unconfirmed';
    const error = result.outcome === 'failed' ? result.error : null;
    await inbox.failSend(begin.id, state, error);
    return settle('failed', { item: { ...begin.item, send: { state, ...(error ? { error } : {}) } } });
  }
}
