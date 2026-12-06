export const PASSWORD = 'SENTINELA-senha-atual';
export const NEW_PASSWORD = 'SENTINELA-senha-nova';
export const ADMIN = 'admin.teste';
export const COMMON = 'comum.teste';
export const PROVISIONAL = 'nova.teste';
export const CREATED_AT = '2026-01-01T12:00:00.000Z';
export const QR = (n: number) => `data:image/png;base64,SENTINELAQR${n}`;

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
const noContent = () => new Response(null, { status: 204 });
export const failure = (status: number, code: string) => json({ error: { code } }, status);

interface Account {
  password: string;
  role: 'administrator' | 'common';
  passwordChangeRequired: boolean;
  disabled?: boolean;
}

const account = (role: Account['role'], passwordChangeRequired = false): Account => ({
  password: PASSWORD,
  role,
  passwordChangeRequired,
});

/** Backend falso com o contrato das specs 003 e 004 (contracts/http-api.md). */
export function fakeBackend() {
  /** Regras de uma senha nova, como no backend. */
  const passwordProblem = (password: string, name: string) => {
    if (password.length < 12 || password.length > 128) return 'PASSWORD_LENGTH';
    if (password.toLowerCase() === name.toLowerCase()) return 'PASSWORD_EQUALS_NAME';
    return undefined;
  };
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
    /** Estado do WhatsApp de cada conta; `state` é o do administrador. */
    states: new Map<string, string>(),
    get state() {
      return backend.states.has(ADMIN) ? (backend.states.get(ADMIN) as string) : 'disconnected';
    },
    set state(value: string) {
      backend.states.set(ADMIN, value);
    },
    qrCount: 0,
    qrAvailable: true,
    pairingFailure: undefined as Response | undefined,
    /** Falhas forçadas por rota ("MÉTODO /caminho"), até serem removidas. */
    failures: new Map<string, Response>(),
    notices: {
      total: 0,
      lastReceivedAt: null as string | null,
      types: {} as object,
    },
    calls: [] as {
      url: string;
      method: string;
      headers: Headers;
      body: string;
    }[],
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
      backend.calls.push({
        url,
        method,
        headers: new Headers(options.headers),
        body,
      });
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
        const found = backend.accounts.get(input.name);
        if (found?.password !== input.password || found.disabled) {
          return failure(401, 'INVALID_CREDENTIALS');
        }
        backend.current = input.name;
        return identity(input.name);
      }
      const own = backend.accounts.get(backend.current ?? '');
      if (!own) return failure(401, 'UNAUTHORIZED');
      // Toda rota protegida, menos `GET /api/session`, leva o nome da conta que a tela mostra.
      const shown = backend.calls.at(-1)?.headers.get('x-account-name');
      if (route !== 'GET /api/session' && shown !== backend.current) {
        return failure(409, 'ACCOUNT_CHANGED');
      }
      switch (route) {
        case 'GET /api/session':
          return identity(backend.current as string);
        case 'DELETE /api/session':
          backend.current = undefined;
          return noContent();
        case 'PUT /api/session/password': {
          const input = JSON.parse(body) as {
            currentPassword: string;
            newPassword: string;
          };
          // Fora dos limites do login: recusada sem conferir nem contar.
          if (input.currentPassword.length < 1 || input.currentPassword.length > 128) {
            return failure(400, 'BAD_REQUEST');
          }
          if (input.currentPassword !== own.password) {
            return failure(400, 'CURRENT_PASSWORD_INCORRECT');
          }
          own.password = input.newPassword;
          own.passwordChangeRequired = false;
          return noContent();
        }
      }
      if (own.passwordChangeRequired) return failure(403, 'PASSWORD_CHANGE_REQUIRED');
      if (url.startsWith('/api/accounts') && own.role !== 'administrator') {
        return failure(403, 'FORBIDDEN');
      }
      switch (route) {
        case 'GET /api/whatsapp/session': {
          const mine = backend.current as string;
          return json({ state: backend.states.has(mine) ? backend.states.get(mine) : 'disconnected' });
        }
        case 'POST /api/whatsapp/session/pairing': {
          if (backend.pairingFailure) return backend.pairingFailure.clone();
          backend.states.set(backend.current as string, 'connecting');
          backend.qrCount += 1;
          return json({
            state: 'connecting',
            qrCode: backend.qrAvailable ? QR(backend.qrCount) : null,
          });
        }
        case 'DELETE /api/whatsapp/session':
          backend.states.set(backend.current as string, 'disconnected');
          return noContent();
        case 'GET /api/whatsapp/notices':
          // Os avisos são só da conexão da conta: as demais não têm nenhum.
          return json(
            backend.current === ADMIN
              ? backend.notices
              : { total: 0, lastReceivedAt: null, types: {} },
          );
        case 'GET /api/accounts':
          return json({
            accounts: [...backend.accounts].map(([name, { role, disabled }]) => ({
              name,
              role,
              status: disabled ? 'disabled' : 'active',
              createdAt: CREATED_AT,
            })),
          });
        case 'POST /api/accounts': {
          const input = JSON.parse(body) as { name: string; password: string };
          if (!/^[A-Za-z0-9._-]{3,32}$/.test(input.name)) return failure(400, 'NAME_INVALID');
          const problem = passwordProblem(input.password, input.name);
          if (problem) return failure(400, problem);
          const taken = [...backend.accounts.keys()].some(
            (name) => name.toLowerCase() === input.name.toLowerCase(),
          );
          if (taken) return failure(409, 'NAME_IN_USE');
          backend.accounts.set(input.name, {
            ...account('common', true),
            password: input.password,
          });
          return new Response(null, { status: 201 });
        }
        case 'PUT /api/accounts/status':
        case 'PUT /api/accounts/password': {
          const input = JSON.parse(body) as {
            name: string;
            status?: string;
            password?: string;
          };
          const target = backend.accounts.get(input.name);
          if (!target) return failure(404, 'NOT_FOUND');
          if (target.role === 'administrator') return failure(403, 'ADMINISTRATOR_PROTECTED');
          if (input.password === undefined) target.disabled = input.status === 'disabled';
          else {
            const problem = passwordProblem(input.password, input.name);
            if (problem) return failure(400, problem);
            target.password = input.password;
            target.passwordChangeRequired = true;
          }
          return noContent();
        }
        default:
          return failure(404, 'NOT_FOUND');
      }
    },
  };
  return backend;
}
