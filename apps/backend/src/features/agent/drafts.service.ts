import { Inject, Injectable } from '@nestjs/common';
import { EvolutionClient, IntegrationError } from '../../integrations/evolution/index.js';
import { SendLimiter } from '../../shared/send-limiter.js';
import { STORAGE, type Storage, type DispatchStart } from '../../storage/index.js';
import type { AgentDispatcher } from './runner.service.js';

export type ApprovalResult =
  | { outcome: 'sent' | 'failed' }
  | { outcome: 'cancelled'; reason: string }
  | { outcome: 'obsolete' | 'expired' | 'refused' | 'absent' };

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
    return { outcome: await this.deliver(start) };
  }

  async deliver(start: DispatchStart): Promise<'sent' | 'failed'> {
    const { connections, inbox, agent } = this.storage;
    const settle = async (outcome: 'sent' | 'failed') => {
      await agent.settle(start.runId, outcome, this.clock());
      return outcome;
    };
    const link = await connections.findLink(start.accountId);
    if (link?.state !== 'linked') return settle('failed');
    try {
      if ((await this.evolution.instanceState(link.name)) !== 'open') return settle('failed');
    } catch (error) {
      if (error instanceof IntegrationError) return settle('failed');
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
    if (begin.outcome === 'existing') return settle(begin.item.send?.state === 'sent' ? 'sent' : 'failed');
    if (begin.outcome !== 'started') return settle('failed');
    // A integração é acionada uma só vez: quem chegou aqui é o único dono da linha `sending`.
    const result = await this.evolution.sendText(link.name, begin.number, start.text);
    if (result.outcome === 'sent') {
      const done = await inbox.finishSend({ id: begin.id, linkName: link.name, externalId: result.id });
      return settle(done === 'sent' ? 'sent' : 'failed');
    }
    await inbox.failSend(
      begin.id,
      result.outcome === 'failed' ? 'failed' : 'unconfirmed',
      result.outcome === 'failed' ? result.error : null,
    );
    return settle('failed');
  }
}
