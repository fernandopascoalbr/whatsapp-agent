// Operações sobre a conexão de cada conta (plan da 004, "Operações" e "Trava e prazos"). Esta área
// não importa nenhuma outra: quem pede é informado por quem a usa.
import { Inject, Injectable } from '@nestjs/common';
import {
  EvolutionClient,
  type InstanceState,
  IntegrationError,
} from '../../integrations/evolution/index.js';
import { ApiException } from '../../shared/safe-exception.filter.js';
import { type InboundMessage, type Link, type RecordResult, STORAGE, type Storage } from '../../storage/index.js';
import { ConnectionLocks } from './connection-locks.js';
import { newLinkName, PRESERVED_LINK } from './link-names.js';

/** Quem pede: a conta e o hash do acesso dela. */
export interface Requester {
  account: { id: string };
  token: Buffer;
}

const STATES = {
  open: 'connected',
  connecting: 'connecting',
  closed: 'disconnected',
  missing: 'disconnected',
} as const satisfies Record<InstanceState, string>;

const unavailable = () => new ApiException(503, 'INTEGRATION_UNAVAILABLE');
const unauthorized = () => new ApiException(401, 'UNAUTHORIZED');

/** As falhas do armazenamento passam adiante; quem usa a área as traduz. */
@Injectable()
export class ConnectionsService {
  /** Criações em curso neste processo: só por elas um vínculo `creating` vale. */
  private readonly pending = new Set<string>();

  constructor(
    @Inject(STORAGE) private readonly storage: Storage,
    @Inject(EvolutionClient) private readonly evolution: EvolutionClient,
    @Inject(ConnectionLocks) private readonly locks: ConnectionLocks,
  ) {}

  /** Nada é guardado: o estado do vínculo vigente é consultado na hora. */
  async state(accountId: string) {
    const link = this.current(await this.storage.connections.findLink(accountId));
    if (link) {
      try {
        return STATES[await this.evolution.instanceState(link.name)];
      } catch (error) {
        if (error instanceof IntegrationError) return 'integration_unavailable';
        throw error;
      }
    }
    const availability = await this.evolution.checkAvailability();
    return availability === 'available' ? 'disconnected' : 'integration_unavailable';
  }

  /** Renova o vínculo existente ou cria outro; uma sessão conectada nunca é substituída. */
  pair(requester: Requester, accept?: number): Promise<{ state: 'connecting'; qrCode: string | null }> {
    const { id } = requester.account;
    return this.locked(id, requester, async () => {
      const link = this.current(await this.storage.connections.findLink(id));
      const instance = link && (await this.evolution.instanceState(link.name));
      if (instance === 'open') throw new ApiException(409, 'SESSION_ALREADY_CONNECTED');
      let qrCode: string | null;
      // Vínculo em encerramento nunca é renovado: a desconexão antiga ainda pode alcançá-lo.
      if (link?.state === 'linked' && instance !== 'missing') {
        await this.ensureAccess(requester);
        qrCode = await this.evolution.connectInstance(link.name);
      } else {
        qrCode = await this.create(requester, accept);
      }
      // O QR code só é entregue a um acesso ainda válido.
      await this.ensureAccess(requester);
      return { state: 'connecting' as const, qrCode };
    });
  }

  disconnect(requester: Requester): Promise<void> {
    const { id } = requester.account;
    return this.locked(id, requester, async () => {
      const link = this.current(await this.storage.connections.findLink(id));
      if (!link) {
        if ((await this.evolution.checkAvailability()) !== 'available') throw unavailable();
        return;
      }
      await this.end(id, link.name, requester);
      await this.ensureAccess(requester);
    });
  }

  /**
   * Redefinição de senha da conta alvo: com a trava até a senha gravada. O vínculo vigente é
   * encerrado; sem vínculo, a integração precisa estar disponível. Tudo a pedido (e condicionado ao
   * acesso) de quem pede, que não é a conta alvo.
   */
  replacePassword(
    accountId: string,
    hash: string,
    attemptKey: Buffer,
    requester: Requester,
  ): Promise<void> {
    return this.locked(accountId, requester, async () => {
      const link = this.current(await this.storage.connections.findLink(accountId));
      if (link) await this.end(accountId, link.name, requester);
      else if ((await this.evolution.checkAvailability()) !== 'available') throw unavailable();
      const now = new Date();
      // Só a redefinição pela gestão sela o conteúdo guardado; a recuperação e a troca não passam `sealAt`.
      const done = await this.storage.accounts.replacePassword(accountId, hash, true, attemptKey, {
        token: requester.token,
        now,
        sealAt: now,
      });
      if (!done) throw unauthorized();
    });
  }

  /** Nomes de criações em curso, para a conferência de resíduo. */
  pendingNames(): string[] {
    return [...this.pending];
  }

  /**
   * Conta o aviso somente em vínculo vigente e, com `message`, a guarda na mesma transação se a
   * coleta está ativa. `counted: false`: nenhum vínculo com esse nome, nada guardado. O conjunto
   * pendente é lido antes da soma.
   */
  async receiveNotice(
    linkName: string,
    event: string,
    message?: InboundMessage,
  ): Promise<RecordResult> {
    const record = () =>
      this.storage.recordNotice(linkName, event, this.pending.has(linkName), message);
    const first = await record();
    if (first.counted || first.repeated || linkName !== PRESERVED_LINK) return first;
    // Ambiente com a sessão preservada e sem conexão alguma: ela é adotada, sem dono.
    await this.storage.connections.adoptPreserved();
    return record();
  }

  private current(link: Link | undefined): Link | undefined {
    if (link?.state === 'creating' && !this.pending.has(link.name)) return undefined;
    return link;
  }

  /**
   * Vínculo novo, em instância nova. A intenção é gravada antes de a integração ser acionada; o nome
   * só sai do conjunto pendente depois de gravado o resultado.
   */
  private async create({ account, token }: Requester, accept?: number): Promise<string | null> {
    const { connections } = this.storage;
    const name = newLinkName();
    this.pending.add(name);
    try {
      if (!(await connections.beginLink(account.id, name, token, new Date(), accept))) throw unauthorized();
      try {
        const qrCode = await this.evolution.createInstance(name);
        await connections.confirmLink(name);
        return qrCode;
      } catch (error) {
        // Não conseguindo limpar, o `creating` fora do conjunto já não vale.
        await connections.clearLink(name).catch(() => {});
        throw error;
      }
    } finally {
      this.pending.delete(name);
    }
  }

  /**
   * Encerra o vínculo `name` da conta, a pedido de um acesso ainda válido. Sem a confirmação da
   * integração ele fica em `ending`; começado, segue até o fim.
   */
  private async end(accountId: string, name: string, { token }: Requester): Promise<void> {
    const { connections } = this.storage;
    if (!(await connections.beginEnding(accountId, name, token, new Date()))) throw unauthorized();
    await this.evolution.logoutInstance(name);
    await this.evolution.deleteInstance(name);
    await connections.clearLink(name);
  }

  /** Antes de acionar a integração ou de entregar o resultado. */
  private async ensureAccess({ token }: Requester): Promise<void> {
    if (!(await this.storage.accounts.findAccess(token, new Date()))) throw unauthorized();
  }

  /** Com a trava da conta, e o acesso de quem pede conferido ao obtê-la. */
  private async locked<T>(
    accountId: string,
    requester: Requester,
    work: () => Promise<T>,
  ): Promise<T> {
    const release = await this.locks.acquire(accountId).catch(() => {
      throw unavailable();
    });
    try {
      await this.ensureAccess(requester);
      return await work();
    } catch (error) {
      if (error instanceof IntegrationError) throw unavailable();
      throw error;
    } finally {
      release();
    }
  }
}
