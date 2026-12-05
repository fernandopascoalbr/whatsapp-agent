export const SECRET = 'SENTINELA-segredo-operador';
export const QR = (n: number) => `data:image/png;base64,SENTINELAQR${n}`;

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const noContent = () => new Response(null, { status: 204 });
export const failure = (status: number, code: string) => json({ error: { code } }, status);

/** Backend falso com o contrato de contracts/http-api.md. */
export function fakeBackend() {
  const backend = {
    authenticated: false,
    state: 'disconnected',
    qrCount: 0,
    qrAvailable: true,
    pairingFailure: undefined as Response | undefined,
    /** Falhas forçadas por rota ("MÉTODO /caminho"), até serem removidas. */
    failures: new Map<string, Response>(),
    notices: { total: 0, lastReceivedAt: null as string | null, types: {} as object },
    calls: [] as { url: string; method: string; headers: Headers; body: string }[],
    count: (route: string) =>
      backend.calls.filter((call) => `${call.method} ${call.url}` === route).length,
    fetch: async (url: string, options: RequestInit = {}) => {
      const method = options.method ?? 'GET';
      const body = String(options.body ?? '');
      backend.calls.push({ url, method, headers: new Headers(options.headers), body });
      const route = `${method} ${url}`;
      if (route === 'POST /api/operator/session') {
        if ((JSON.parse(body) as { secret: string }).secret !== SECRET) {
          return failure(401, 'INVALID_CREDENTIALS');
        }
        backend.authenticated = true;
        return noContent();
      }
      if (!backend.authenticated) return failure(401, 'UNAUTHORIZED');
      const forced = backend.failures.get(route);
      if (forced) return forced.clone();
      switch (route) {
        case 'GET /api/operator/session':
          return noContent();
        case 'DELETE /api/operator/session':
          backend.authenticated = false;
          return noContent();
        case 'GET /api/whatsapp/session':
          return json({ state: backend.state });
        case 'POST /api/whatsapp/session/pairing': {
          if (backend.pairingFailure) return backend.pairingFailure.clone();
          backend.state = 'connecting';
          backend.qrCount += 1;
          return json({ state: 'connecting', qrCode: backend.qrAvailable ? QR(backend.qrCount) : null });
        }
        case 'DELETE /api/whatsapp/session':
          backend.state = 'disconnected';
          return noContent();
        case 'GET /api/whatsapp/notices':
          return json(backend.notices);
        default:
          return failure(404, 'NOT_FOUND');
      }
    },
  };
  return backend;
}
