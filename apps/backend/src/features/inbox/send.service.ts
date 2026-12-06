import { Inject, Injectable } from '@nestjs/common';
import { EvolutionClient, IntegrationError } from '../../integrations/evolution/index.js';
import { ApiException } from '../../shared/safe-exception.filter.js';
import { type MessageItem, type SendStart, STORAGE, type Storage } from '../../storage/index.js';
import { SendLimiter } from '../../shared/send-limiter.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const MAX_TEXT = 4096;

/** Quem pede: a conta e o hash do acesso dela. */
interface Requester {
  account: { id: string };
  token: Buffer;
}

const bad = () => new ApiException(400, 'BAD_REQUEST');
const notConnected = () => new ApiException(409, 'SESSION_NOT_CONNECTED');

/** Item no formato da resposta, com o horário em texto. */
const shown = (item: MessageItem) => ({ ...item, at: item.at.toISOString() });

/**
 * Resposta manual a uma conversa individual (FR-008). Prazos somados, em segundos: vínculo 3,5,
 * estado 5, `beginSend` 3,5, `sendText` 20, `finishSend` 3,5, acesso 3,5 = 39 (a verificação do
 * acesso no início é da guarda da rota). Não usa a trava de conexão da 004: não altera o vínculo.
 */
@Injectable()
export class SendService {
  constructor(
    @Inject(STORAGE) private readonly storage: Storage,
    @Inject(EvolutionClient) private readonly evolution: EvolutionClient,
    @Inject(SendLimiter) private readonly limiter: SendLimiter,
  ) {}

  async send({ account, token }: Requester, conversationId: string, body: unknown) {
    const { text, key } = (body ?? {}) as { text?: unknown; key?: unknown };
    if (typeof text !== 'string' || text.trim() === '' || text.includes('\0')) throw bad();
    if (Array.from(text).length > MAX_TEXT || typeof key !== 'string' || !UUID.test(key)) throw bad();
    if (!UUID.test(conversationId)) throw new ApiException(404, 'NOT_FOUND');

    const { connections, inbox } = this.storage;
    const link = await connections.findLink(account.id);
    if (link?.state !== 'linked') throw notConnected();
    try {
      if ((await this.evolution.instanceState(link.name)) !== 'open') throw notConnected();
    } catch (error) {
      if (error instanceof IntegrationError) throw new ApiException(503, 'INTEGRATION_UNAVAILABLE');
      throw error;
    }

    const start = await inbox.beginSend({
      accountId: account.id,
      conversationId,
      linkName: link.name,
      key,
      text,
      now: new Date(),
      allow: () => this.limiter.allow(account.id),
    });
    if (start.outcome === 'existing') return shown(start.item);
    if (start.outcome !== 'started') throw refusal(start.outcome);

    // A integração é acionada uma só vez: quem chegou aqui é o único dono da linha `sending`.
    const result = await this.evolution.sendText(link.name, start.number, text);
    let send: NonNullable<MessageItem['send']>;
    if (result.outcome === 'sent') {
      const done = await inbox.finishSend({ id: start.id, linkName: link.name, externalId: result.id });
      await this.ensureAccess(token);
      if (done === 'dropped') throw notConnected();
      send = { state: 'sent' };
    } else {
      const state = result.outcome === 'failed' ? 'failed' : 'unconfirmed';
      const error = result.outcome === 'failed' ? result.error : null;
      await inbox.failSend(start.id, state, error);
      await this.ensureAccess(token);
      send = { state, ...(error ? { error } : {}) };
    }
    return shown({ ...start.item, send });
  }

  /** Antes de entregar o resultado, como na 004. */
  private async ensureAccess(token: Buffer): Promise<void> {
    if (!(await this.storage.accounts.findAccess(token, new Date()))) throw new ApiException(401, 'UNAUTHORIZED');
  }
}

function refusal(outcome: Exclude<SendStart['outcome'], 'started' | 'existing'>): ApiException {
  switch (outcome) {
    case 'absent':
      return new ApiException(404, 'NOT_FOUND');
    case 'read_only':
      return new ApiException(403, 'CONVERSATION_READ_ONLY');
    case 'key_reused':
      return new ApiException(409, 'SEND_KEY_REUSED');
    case 'limited':
      return new ApiException(429, 'SEND_RATE_LIMIT');
    case 'not_connected':
      return notConnected();
  }
}
