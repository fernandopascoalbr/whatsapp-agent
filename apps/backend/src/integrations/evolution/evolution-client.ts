import { Inject, Injectable } from '@nestjs/common';
import { type Config, CONFIG } from '../../shared/config.js';

export type Availability = 'available' | 'unauthenticated' | 'unavailable';
export type InstanceState = 'open' | 'connecting' | 'closed' | 'missing';

/** Instância única da base. */
const INSTANCE = 'operator';
const WEBHOOK_URL = 'http://backend:3000/webhooks/evolution';

/** Falha sem detalhes de propósito: o que a Evolution responde não é repassado nem registrado. */
export class IntegrationError extends Error {
  constructor() {
    super('integração indisponível');
    this.name = 'IntegrationError';
  }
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
      const response = await this.request('GET', '/instance/fetchInstances', 3000);
      await response.body?.cancel();
      if (response.ok) return 'available';
      if (response.status === 401 || response.status === 403) return 'unauthenticated';
      return 'unavailable';
    } catch {
      return 'unavailable';
    }
  }

  async instanceState(): Promise<InstanceState> {
    const body = await this.call('GET', `/instance/connectionState/${INSTANCE}`, 5000, [404]);
    if (body === undefined) return 'missing';
    const state = (body as { instance?: { state?: unknown } } | null)?.instance?.state;
    return state === 'open' || state === 'connecting' ? state : 'closed';
  }

  /** Cria a instância e devolve o QR code, se vier. */
  async createInstance(): Promise<string | null> {
    const body = await this.call('POST', '/instance/create', 20_000, [], {
      instanceName: INSTANCE,
      integration: 'WHATSAPP-BAILEYS',
      qrcode: true,
      groupsIgnore: true,
      alwaysOnline: false,
      readMessages: false,
      readStatus: false,
      syncFullHistory: false,
      webhook: {
        url: WEBHOOK_URL,
        byEvents: false,
        base64: false,
        headers: { 'x-webhook-secret': this.config.webhookSecret },
        events: ['MESSAGES_UPSERT', 'CONNECTION_UPDATE'],
      },
    });
    return qrImage((body as { qrcode?: { base64?: unknown } } | null)?.qrcode?.base64);
  }

  /** QR code vigente, ou reconexão de uma sessão existente (sem QR). */
  async connectInstance(): Promise<string | null> {
    const body = await this.call('GET', `/instance/connect/${INSTANCE}`, 20_000);
    return qrImage((body as { base64?: unknown } | null)?.base64);
  }

  /** `400` e `404` significam que não há o que encerrar. */
  async logoutInstance(): Promise<void> {
    await this.call('DELETE', `/instance/logout/${INSTANCE}`, 20_000, [400, 404]);
  }

  async deleteInstance(): Promise<void> {
    await this.call('DELETE', `/instance/delete/${INSTANCE}`, 20_000, [400, 404]);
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
