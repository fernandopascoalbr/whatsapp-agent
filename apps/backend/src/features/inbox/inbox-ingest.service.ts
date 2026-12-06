import { Inject, Injectable } from '@nestjs/common';
import { EvolutionClient } from '../../integrations/evolution/index.js';
import { ApiException } from '../../shared/safe-exception.filter.js';
import { type InboundMessage, STORAGE, type Storage } from '../../storage/index.js';
import { parseMessageNotice } from './message-notice.js';

const MAX_GROUP_NAME = 256;

/** Entrada da caixa de entrada pelo aviso da integração (contracts/evolution.md). */
@Injectable()
export class InboxIngestService {
  constructor(
    @Inject(STORAGE) private readonly storage: Storage,
    @Inject(EvolutionClient) private readonly evolution: EvolutionClient,
  ) {}

  /**
   * A mensagem do aviso, se houver. `messages.upsert` com `data` inválida é `400`; aviso válido sem
   * conversa (status, canal, protocolo) só conta. Os demais eventos não carregam mensagem.
   */
  interpret(event: string, data: unknown): InboundMessage | undefined {
    if (event !== 'messages.upsert') return undefined;
    const parsed = parseMessageNotice(data);
    if (parsed.outcome === 'invalid') throw new ApiException(400, 'BAD_REQUEST');
    return parsed.outcome === 'message' ? parsed.message : undefined;
  }

  /**
   * Obtém e grava o nome do grupo, depois da transação do aviso. Falha da integração ou do
   * armazenamento é ignorada: o nome é opcional e a mensagem já está guardada.
   */
  async nameGroup(linkName: string, groupJid: string): Promise<void> {
    try {
      const subject = await this.evolution.groupSubject(linkName, groupJid);
      if (subject === null) return;
      await this.storage.inbox.setGroupName(
        linkName,
        groupJid,
        subject.trim().slice(0, MAX_GROUP_NAME),
        new Date(),
      );
    } catch {
      // Nada da falha é repassado nem registrado.
    }
  }
}
