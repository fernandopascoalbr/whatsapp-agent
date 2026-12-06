/** Evolution API falsa, com as rotas de contracts/evolution.md e somente dados sintéticos. */
import { once } from 'node:events';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';

/** Marcador presente em tudo o que a Evolution falsa responde. */
export const EVOLUTION_BODY_SENTINEL = 'SENTINELA-CORPO-EVOLUTION';

/** Campos pessoais que a listagem real devolve e que a aplicação não pode ler nem repassar. */
const PERSONAL = {
  ownerJid: '00000000000@s.whatsapp.net',
  number: '00000000000',
  profileName: 'SENTINELA-PERFIL',
  token: 'SENTINELA-TOKEN-INSTANCIA',
};

export interface RecordedCall {
  method: string;
  path: string;
  apikey: string | undefined;
  body: unknown;
}

/** Um pedido retido: já chegou ou vai chegar, e o teste decide o destino dele. */
export interface Held {
  /** Resolvida quando o pedido chega. */
  readonly arrived: Promise<void>;
  /** Executa agora e responde. */
  respond(): Promise<void>;
  /** Derruba a ligação sem executar: pedido abandonado. */
  drop(): Promise<void>;
  /** Efeito atrasado: executa um pedido já derrubado (ou cujo prazo venceu), sem responder. */
  execute(): Promise<void>;
}

interface Pending {
  response: ServerResponse;
  run(): [number, unknown];
}

interface Hold {
  route: string;
  arrive(pending: Pending): void;
}

export class FakeEvolution {
  calls: RecordedCall[] = [];
  /** Instâncias por nome, com o estado delas. */
  instances = new Map<string, string>();
  /** QR devolvido por create e connect; `null` = resposta sem QR. */
  qrCode: string | null = 'data:image/png;base64,SENTINELAQR1';
  /** `connect` em sessão restaurável passa o estado a `open`. */
  connectRestores = false;
  /** Força o status de todas as respostas. */
  forcedStatus: number | undefined;
  /** Status forçado por "MÉTODO /caminho"; uma chave terminada em `/` vale para o prefixo. */
  routeStatus = new Map<string, number>();
  delayMs = 0;
  /** Nome de grupo por JID, devolvido por `findGroupInfos`; resposta bruta quando não é texto. */
  groups = new Map<string, unknown>();
  private sent = 0;

  private holds: Hold[] = [];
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
    this.instances.clear();
    this.qrCode = 'data:image/png;base64,SENTINELAQR1';
    this.connectRestores = false;
    this.forcedStatus = undefined;
    this.routeStatus.clear();
    this.delayMs = 0;
    this.groups.clear();
    this.sent = 0;
    this.holds = [];
  }

  /** Corpo do último pedido de criação de instância. */
  get createBody(): Record<string, unknown> | undefined {
    const call = this.calls.findLast((item) => item.path === '/instance/create');
    return call?.body as Record<string, unknown> | undefined;
  }

  /** Chamadas no formato "MÉTODO /caminho". */
  routes(): string[] {
    return this.calls.map((call) => `${call.method} ${call.path}`);
  }

  /** Somente as chamadas que acionam a integração (spec, "Acionar"). */
  triggers(): string[] {
    return this.routes().filter(
      (route) => !route.includes('/fetchInstances') && !route.includes('/connectionState/'),
    );
  }

  /** Retém o próximo pedido da rota; uma rota terminada em `/` vale para o prefixo. */
  hold(route: string): Held {
    let arrive!: (pending: Pending) => void;
    const received = new Promise<Pending>((resolve) => (arrive = resolve));
    this.holds.push({ route, arrive });
    return {
      arrived: received.then(() => {}),
      respond: async () => {
        const { response, run } = await received;
        this.send(response, ...run());
      },
      drop: async () => {
        (await received).response.destroy();
      },
      execute: async () => {
        (await received).run();
      },
    };
  }

  private async handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    let raw = '';
    for await (const chunk of request) raw += chunk;
    const method = request.method ?? '';
    const path = request.url ?? '';
    const apikey = request.headers.apikey as string | undefined;
    const body = raw ? (JSON.parse(raw) as unknown) : undefined;
    this.calls.push({ method, path, apikey, body });
    if (this.delayMs > 0) await delay(this.delayMs);

    const route = `${method} ${path}`;
    const run = () => this.answer(route, apikey, body);
    const index = this.holds.findIndex((hold) => matches(hold.route, route));
    if (index < 0) return this.send(response, ...run());
    const [hold] = this.holds.splice(index, 1);
    hold!.arrive({ response, run });
  }

  private send(response: ServerResponse, status: number, body: unknown): void {
    if (response.destroyed) return;
    response.writeHead(status, { 'content-type': 'application/json' });
    const marked = Array.isArray(body)
      ? body
      : { ...(body as object), detail: EVOLUTION_BODY_SENTINEL };
    response.end(JSON.stringify(marked));
  }

  /** Executa o pedido sobre as instâncias e devolve a resposta. */
  private answer(route: string, apikey: string | undefined, body: unknown): [number, unknown] {
    if (apikey !== this.apiKey) return [401, {}];
    const forced =
      this.forcedStatus ?? [...this.routeStatus].find(([key]) => matches(key, route))?.[1];
    if (forced !== undefined) return [forced, {}];

    if (route === 'GET /instance/fetchInstances') {
      const rows = [...this.instances].map(([name, connectionStatus]) => ({
        name,
        connectionStatus,
        ...PERSONAL,
        detail: EVOLUTION_BODY_SENTINEL,
      }));
      return [200, rows];
    }
    const qr = this.qrCode === null ? {} : { base64: this.qrCode };
    if (route === 'POST /instance/create') {
      const name = (body as { instanceName: string }).instanceName;
      if (this.instances.has(name)) return [403, {}];
      this.instances.set(name, 'connecting');
      return [201, { instance: { instanceName: name, state: 'connecting' }, qrcode: qr }];
    }

    if (route.startsWith('GET /group/findGroupInfos/')) {
      const jid = new URL(route.slice(4), 'http://x').searchParams.get('groupJid') ?? '';
      return this.groups.has(jid) ? [200, { id: jid, subject: this.groups.get(jid) }] : [404, {}];
    }
    if (/^POST \/message\/sendText\/[^/]+$/.test(route)) {
      return [201, { key: { id: `SENTINELA-ENVIO-${++this.sent}` } }];
    }

    const found = /^(GET|DELETE) \/instance\/(connectionState|connect|logout|delete)\/([^/]+)$/.exec(
      route,
    );
    if (!found) return [404, {}];
    const [, method, action, name = ''] = found;
    const state = this.instances.get(name);
    if (state === undefined) return [404, {}];
    const instance = { instanceName: name, state };

    switch (`${method} ${action}`) {
      case 'GET connectionState':
        return [200, { instance }];
      case 'GET connect':
        if (this.connectRestores) {
          this.instances.set(name, 'open');
          return [200, { instance: { ...instance, state: 'open' } }];
        }
        if (this.qrCode !== null) this.instances.set(name, 'connecting');
        return [200, qr];
      case 'DELETE logout':
        if (state === 'close') return [400, {}];
        this.instances.set(name, 'close');
        return [200, {}];
      case 'DELETE delete':
        this.instances.delete(name);
        return [200, {}];
      default:
        return [404, {}];
    }
  }
}

const matches = (key: string, route: string) =>
  key.endsWith('/') ? route.startsWith(key) : route === key;
