export const PASSWORD = 'SENTINELA-senha-atual';
export const NEW_PASSWORD = 'SENTINELA-senha-nova';
export const ADMIN = 'admin.teste';
export const COMMON = 'comum.teste';
export const PROVISIONAL = 'nova.teste';
export const QR = (n: number) => `data:image/png;base64,SENTINELAQR${n}`;

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const noContent = () => new Response(null, { status: 204 });
export const failure = (status: number, code: string) => json({ error: { code } }, status);

interface Account {
  password: string;
  role: 'administrator' | 'common';
  passwordChangeRequired: boolean;
}

const account = (role: Account['role'], passwordChangeRequired = false): Account => ({
  password: PASSWORD,
  role,
  passwordChangeRequired,
});

/** Backend falso com o contrato de specs/003-accounts-auth/contracts/http-api.md. */
export function fakeBackend() {
  const backend = {
    accounts: new Map<string, Account>([
      [ADMIN, account('administrator')],
      [COMMON, account('common')],
      [PROVISIONAL, account('common', true)],
    ]),
    /** Conta do acesso em vigor (o papel do cookie); `undefined` sem acesso. */
    current: undefined as string | undefined,
    health: {
      backend: 'available',
      whatsappIntegration: 'available',
      storage: 'available',
      administrator: 'present',
    } as Record<string, unknown>,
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
    /** Pedidos feitos, sem a consulta pública de estado. */
    routes: () =>
      backend.calls
        .filter((call) => call.url !== '/api/health')
        .map((call) => `${call.method} ${call.url}`),
    fetch: async (url: string, options: RequestInit = {}) => {
      const method = options.method ?? 'GET';
      const body = String(options.body ?? '');
      backend.calls.push({ url, method, headers: new Headers(options.headers), body });
      const route = `${method} ${url}`;
      const forced = backend.failures.get(route);
      if (forced) return forced.clone();
      if (route === 'GET /api/health') return json(backend.health);
      const identity = (name: string) => {
        const { role, passwordChangeRequired } = backend.accounts.get(name) as Account;
        return json({ name, role, passwordChangeRequired });
      };
      if (route === 'POST /api/session') {
        const input = JSON.parse(body) as { name: string; password: string };
        if (backend.accounts.get(input.name)?.password !== input.password) {
          return failure(401, 'INVALID_CREDENTIALS');
        }
        backend.current = input.name;
        return identity(input.name);
      }
      const own = backend.accounts.get(backend.current ?? '');
      if (!own) return failure(401, 'UNAUTHORIZED');
      switch (route) {
        case 'GET /api/session':
          return identity(backend.current as string);
        case 'DELETE /api/session':
          backend.current = undefined;
          return noContent();
        case 'PUT /api/session/password': {
          const input = JSON.parse(body) as { currentPassword: string; newPassword: string };
          if (input.currentPassword !== own.password) {
            return failure(400, 'CURRENT_PASSWORD_INCORRECT');
          }
          own.password = input.newPassword;
          own.passwordChangeRequired = false;
          return noContent();
        }
      }
      if (own.passwordChangeRequired) return failure(403, 'PASSWORD_CHANGE_REQUIRED');
      if (own.role !== 'administrator') return failure(403, 'FORBIDDEN');
      switch (route) {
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
