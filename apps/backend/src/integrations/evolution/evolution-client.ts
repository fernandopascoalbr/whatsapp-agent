import { Inject, Injectable } from '@nestjs/common';
import { type Config, CONFIG } from '../../shared/config.js';

export type Availability = 'available' | 'unauthenticated' | 'unavailable';
export type InstanceState = 'open' | 'connecting' | 'closed' | 'missing';

/**
 * Prazo de cada chamada, em milissegundos (plan, "Trava e prazos"). A maior ocupação de uma conexão
 * é a soma deles com os do armazenamento; os testes os reduzem.
 */
export const TIMEOUTS = {
  availability: 3000,
  list: 5000,
  state: 5000,
  create: 20_000,
  connect: 20_000,
  logout: 15_000,
  delete: 15_000,
  group: 3000,
  send: 20_000,
};

const WEBHOOK_URL = 'http://backend:3000/webhooks/evolution';

/** Falha sem detalhes de propósito: o que a Evolution responde não é repassado nem registrado. */
export class IntegrationError extends Error {
  constructor() {
    super('integração indisponível');
    this.name = 'IntegrationError';
  }
}

/** Resultado de um envio de texto; a causa nunca é a resposta da integração. */
export type SendResult =
  | { outcome: 'sent'; id: string }
  | { outcome: 'failed'; error: 'INTEGRATION_UNAVAILABLE' | 'REJECTED' }
  /** O pedido pode ter chegado: não se sabe se a mensagem saiu. */
  | { outcome: 'unconfirmed' };

/** A conexão falhou antes de qualquer resposta e antes de o pedido ser entregue. */
const NEVER_SENT = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EHOSTUNREACH', 'ENETUNREACH', 'EAI_AGAIN']);

function neverSent(error: unknown): boolean {
  const code = (error as { cause?: { code?: unknown } } | null)?.cause?.code;
  return typeof code === 'string' && NEVER_SENT.has(code);
}

/** Só uma imagem PNG embutida é aceita como QR code. */
const qrImage = (value: unknown): string | null =>
  typeof value === 'string' && value.startsWith('data:image/png;base64,') ? value : null;

/**
 * Único ponto que usa a chave da Evolution (contracts/evolution.md). Respostas e erros dela nunca
 * são repassados nem registrados em log.
 */
@Injectable()
export class EvolutionClient {
  constructor(@Inject(CONFIG) private readonly config: Config) {}

  async checkAvailability(): Promise<Availability> {
    try {
      const response = await this.request('GET', '/instance/fetchInstances', TIMEOUTS.availability);
      await response.body?.cancel();
      if (response.ok) return 'available';
      if (response.status === 401 || response.status === 403) return 'unauthenticated';
      return 'unavailable';
    } catch {
      return 'unavailable';
    }
  }

  /** Nomes das instâncias. Os demais campos da listagem, que incluem dados pessoais, não são lidos. */
  async listInstances(): Promise<string[]> {
    const body = await this.call('GET', '/instance/fetchInstances', TIMEOUTS.list);
    if (!Array.isArray(body)) throw new IntegrationError();
    return body.flatMap((item) => {
      const name = (item as { name?: unknown } | null)?.name;
      return typeof name === 'string' ? [name] : [];
    });
  }

  async instanceState(name: string): Promise<InstanceState> {
    const path = `/instance/connectionState/${name}`;
    const body = await this.call('GET', path, TIMEOUTS.state, [404]);
    if (body === undefined) return 'missing';
    const state = (body as { instance?: { state?: unknown } } | null)?.instance?.state;
    return state === 'open' || state === 'connecting' ? state : 'closed';
  }

  /** Cria a instância e devolve o QR code, se vier. */
  async createInstance(name: string): Promise<string | null> {
    const body = await this.call('POST', '/instance/create', TIMEOUTS.create, [], {
      instanceName: name,
      integration: 'WHATSAPP-BAILEYS',
      qrcode: true,
      groupsIgnore: false,
      alwaysOnline: false,
      readMessages: false,
      readStatus: false,
      syncFullHistory: false,
      webhook: {
        url: WEBHOOK_URL,
        byEvents: false,
        base64: true,
        headers: { 'x-webhook-secret': this.config.webhookSecret },
        events: ['MESSAGES_UPSERT', 'CONNECTION_UPDATE'],
      },
    });
    return qrImage((body as { qrcode?: { base64?: unknown } } | null)?.qrcode?.base64);
  }

  /**
   * Nome do grupo; somente `subject` é lido. Qualquer falha, resposta fora do formato ou nome vazio
   * resulta em `null`: o nome é opcional e nada da resposta é repassado.
   */
  async groupSubject(name: string, groupJid: string): Promise<string | null> {
    try {
      const path = `/group/findGroupInfos/${encodeURIComponent(name)}?groupJid=${encodeURIComponent(groupJid)}`;
      const body = await this.call('GET', path, TIMEOUTS.group);
      const subject = (body as { subject?: unknown } | null)?.subject;
      return typeof subject === 'string' && subject.trim() ? subject : null;
    } catch {
      return null;
    }
  }

  /**
   * Envia um texto a um número. Somente `key.id` é lido da resposta: `4xx` é recusa; rede, `5xx`,
   * prazo ou resposta sem identificador deixam o envio sem confirmação, salvo falha antes de o
   * pedido chegar.
   */
  async sendText(name: string, number: string, text: string): Promise<SendResult> {
    let response: Response;
    try {
      response = await this.request('POST', `/message/sendText/${encodeURIComponent(name)}`, TIMEOUTS.send, {
        number,
        text,
      });
    } catch (error) {
      return neverSent(error)
        ? { outcome: 'failed', error: 'INTEGRATION_UNAVAILABLE' }
        : { outcome: 'unconfirmed' };
    }
    try {
      if (response.ok) {
        const id = ((await response.json()) as { key?: { id?: unknown } } | null)?.key?.id;
        return typeof id === 'string' && id.length > 0 && id.length <= 128
          ? { outcome: 'sent', id }
          : { outcome: 'unconfirmed' };
      }
      await response.body?.cancel();
    } catch {
      return { outcome: 'unconfirmed' };
    }
    return response.status >= 400 && response.status < 500
      ? { outcome: 'failed', error: 'REJECTED' }
      : { outcome: 'unconfirmed' };
  }

  /** QR code vigente, ou reconexão de uma sessão existente (sem QR). */
  async connectInstance(name: string): Promise<string | null> {
    const body = await this.call('GET', `/instance/connect/${name}`, TIMEOUTS.connect);
    return qrImage((body as { base64?: unknown } | null)?.base64);
  }

  /** `400` (não conectada) e `404` significam que não há o que encerrar. */
  async logoutInstance(name: string): Promise<void> {
    await this.call('DELETE', `/instance/logout/${name}`, TIMEOUTS.logout, [400, 404]);
  }

  /**
   * Remove a instância. A Evolution responde `400` a qualquer falha da remoção: ele só confirma o
   * fim se a consulta seguinte disser que a instância não existe.
   */
  async deleteInstance(name: string): Promise<void> {
    let response: Response;
    try {
      response = await this.request('DELETE', `/instance/delete/${name}`, TIMEOUTS.delete);
      await response.body?.cancel();
    } catch {
      throw new IntegrationError();
    }
    if (response.ok || response.status === 404) return;
    if (response.status === 400 && (await this.instanceState(name)) === 'missing') return;
    throw new IntegrationError();
  }

  /** Corpo JSON de uma resposta 2xx; `undefined` para os status tolerados. */
  private async call(
    method: string,
    path: string,
    timeoutMs: number,
    tolerated: number[] = [],
    payload?: object,
  ): Promise<unknown> {
    try {
      const response = await this.request(method, path, timeoutMs, payload);
      if (response.ok) return await response.json();
      await response.body?.cancel();
      if (tolerated.includes(response.status)) return undefined;
    } catch {
      // A causa pode citar o endereço interno ou trechos da resposta.
    }
    throw new IntegrationError();
  }

  private request(
    method: string,
    path: string,
    timeoutMs: number,
    payload?: object,
  ): Promise<Response> {
    return fetch(new URL(path, this.config.evolutionBaseUrl), {
      method,
      headers: {
        apikey: this.config.evolutionApiKey,
        ...(payload && { 'content-type': 'application/json' }),
      },
      body: payload && JSON.stringify(payload),
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });
  }
}
