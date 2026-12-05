/** Evolution API falsa, com as rotas de contracts/evolution.md e somente dados sintéticos. */
import { once } from 'node:events';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';

/** Marcador presente em tudo o que a Evolution falsa responde. */
export const EVOLUTION_BODY_SENTINEL = 'SENTINELA-CORPO-EVOLUTION';

export interface RecordedCall {
  method: string;
  path: string;
  apikey: string | undefined;
  body: unknown;
}

export class FakeEvolution {
  calls: RecordedCall[] = [];
  /** `undefined` = a instância não existe (404). */
  instanceState: string | undefined;
  /** QR devolvido por create e connect; `null` = resposta sem QR. */
  qrCode: string | null = 'data:image/png;base64,SENTINELAQR1';
  /** `connect` em sessão restaurável passa o estado a `open`. */
  connectRestores = false;
  /** Força o status de todas as respostas. */
  forcedStatus: number | undefined;
  /** Status forçado por "MÉTODO /caminho". */
  routeStatus = new Map<string, number>();
  delayMs = 0;

  private server: Server | undefined;
  private port = 0;

  constructor(readonly apiKey: string) {}

  get url(): string {
    return `http://127.0.0.1:${this.port}`;
  }

  async start(): Promise<void> {
    this.server = createServer((request, response) => void this.handle(request, response));
    this.server.listen(this.port, '127.0.0.1');
    await once(this.server, 'listening');
    this.port = (this.server.address() as AddressInfo).port;
  }

  /** Derruba o servidor; `start` volta no mesmo endereço. */
  async stop(): Promise<void> {
    if (!this.server) return;
    this.server.closeAllConnections();
    await new Promise((resolve) => this.server?.close(resolve));
    this.server = undefined;
  }

  reset(): void {
    this.calls = [];
    this.instanceState = undefined;
    this.qrCode = 'data:image/png;base64,SENTINELAQR1';
    this.connectRestores = false;
    this.forcedStatus = undefined;
    this.routeStatus.clear();
    this.delayMs = 0;
  }

  /** Chamadas no formato "MÉTODO /caminho". */
  routes(): string[] {
    return this.calls.map((call) => `${call.method} ${call.path}`);
  }

  private async handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    let raw = '';
    for await (const chunk of request) raw += chunk;
    const method = request.method ?? '';
    const path = request.url ?? '';
    const apikey = request.headers.apikey as string | undefined;
    this.calls.push({ method, path, apikey, body: raw ? JSON.parse(raw) : undefined });
    if (this.delayMs > 0) await delay(this.delayMs);

    const [status, body] = this.answer(method, path, apikey);
    response.writeHead(status, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ ...body, detail: EVOLUTION_BODY_SENTINEL }));
  }

  private answer(method: string, path: string, apikey?: string): [number, object] {
    if (apikey !== this.apiKey) return [401, {}];
    const forced = this.forcedStatus ?? this.routeStatus.get(`${method} ${path}`);
    if (forced !== undefined) return [forced, {}];
    const exists = this.instanceState !== undefined;
    const instance = { instanceName: 'operator', state: this.instanceState };
    const qr = this.qrCode === null ? {} : { base64: this.qrCode };

    switch (`${method} ${path}`) {
      case 'GET /instance/fetchInstances':
        return [200, {}];
      case 'GET /instance/connectionState/operator':
        return exists ? [200, { instance }] : [404, {}];
      case 'POST /instance/create':
        if (exists) return [403, {}];
        this.instanceState = 'connecting';
        return [201, { instance, qrcode: qr }];
      case 'GET /instance/connect/operator':
        if (!exists) return [404, {}];
        if (this.connectRestores) {
          this.instanceState = 'open';
          return [200, { instance: { ...instance, state: 'open' } }];
        }
        if (this.qrCode !== null) this.instanceState = 'connecting';
        return [200, qr];
      case 'DELETE /instance/logout/operator':
        if (!exists) return [404, {}];
        if (this.instanceState === 'close') return [400, {}];
        this.instanceState = 'close';
        return [200, {}];
      case 'DELETE /instance/delete/operator':
        if (!exists) return [404, {}];
        this.instanceState = undefined;
        return [200, {}];
      default:
        return [404, {}];
    }
  }
}
