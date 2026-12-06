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
/** Cursor opaco: posição da próxima página, em base64url. */
const cursorOf = (index: number) => Buffer.from(String(index)).toString('base64url');
export function paginate<T>(items: T[], url: string) {
  const params = new URL(url, 'http://x').searchParams;
  const start = params.get('before') ? Number(Buffer.from(params.get('before') as string, 'base64url')) : 0;
  const limit = Number(params.get('limit') ?? 20);
  const end = start + limit;
  return { items: items.slice(start, end), next: end < items.length ? cursorOf(end) : null };
}
export const message = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  origin: 'received',
  kind: 'text',
  text: `texto ${id}`,
  truncated: false,
  at: '2026-01-01T12:00:00.000Z',
  authorName: null,
  authorNumber: null,
  bytes: null,
  image: null,
  send: null,
  ...extra,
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
    /** Caixa de entrada (contrato da 005). Mensagens: mais novas primeiro. */
    inbox: {
      accepted: true,
      policyVersion: 1,
      collecting: true,
      retentionDays: 30,
      conversations: [] as object[],
      messages: new Map<string, object[]>(),
      contacts: [] as object[],
      media: [] as { kind: string }[],
      images: new Set<string>(),
      sent: [] as { id: string; text: string; key: string }[],
      sendState: 'sent',
      sendError: undefined as string | undefined,
      sendFailure: undefined as Response | undefined,
      sealedAt: null as string | null,
      linkState: 'linked',
    },
    agent: {
      overview: {
        noticeVersion: 1,
        accepted: false,
        enabled: false,
        pausedReason: null as string | null,
        provider: null as string | null,
        model: null as string | null,
        mode: 'approval',
        prompt: null as string | null,
        usingDefaultPrompt: true,
        timezone: 'UTC',
        windows: Array.from({ length: 7 }, () => [{ start: 0, end: 1440 }]),
        defaults: { model: { anthropic: 'claude-test', openai: 'gpt-test' } },
        pendingCount: 0,
      },
      available: true,
      tokens: new Map<string, string>(),
      unreadable: new Set<string>(),
      tokenFailure: undefined as Response | undefined,
      saveFailure: undefined as Response | undefined,
      drafts: [] as { id: string; conversationId: string; text: string; createdAt: string; expiresAt: string }[],
      runs: [] as object[],
      /** Resultado da próxima aprovação (nulo = enviada). */
      approveFailure: undefined as Response | undefined,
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
    agentRoute: (method: string, url: string, body: string) => {
      const { agent } = backend;
      const path = url.split('?')[0] as string;
      const input = body ? (JSON.parse(body) as Record<string, unknown>) : {};
      if (method === 'GET' && path === '/api/agent') return json(agent.overview);
      if (method === 'PUT' && path === '/api/agent') {
        if (agent.saveFailure) return agent.saveFailure.clone();
        Object.assign(agent.overview, input, { usingDefaultPrompt: input.prompt == null });
        return noContent();
      }
      if (method === 'POST' && path === '/api/agent/accept') {
        if (input.version !== agent.overview.noticeVersion) return failure(409, 'ACCEPT_VERSION_OUTDATED');
        agent.overview.accepted = true;
        return noContent();
      }
      if (method === 'POST' && path === '/api/agent/resume') {
        if (agent.unreadable.size > 0) return failure(409, 'AGENT_NOT_READY');
        agent.overview.pausedReason = null;
        return noContent();
      }
      if (method === 'GET' && path === '/api/agent/credentials') {
        return json({
          available: agent.available,
          items: [...agent.tokens.keys()].map((provider) => ({
            provider,
            mask: '••••1234',
            state: agent.unreadable.has(provider) ? 'unreadable' : 'ok',
          })),
        });
      }
      const credential = /^\/api\/agent\/credentials\/(anthropic|openai)$/.exec(path);
      if (credential && method === 'PUT') {
        if (agent.tokenFailure) return agent.tokenFailure.clone();
        agent.tokens.set(credential[1] as string, String(input.token));
        agent.unreadable.delete(credential[1] as string);
        return noContent();
      }
      if (credential && method === 'DELETE') {
        agent.tokens.delete(credential[1] as string);
        return noContent();
      }
      if (method === 'GET' && path === '/api/agent/drafts') return json(paginate(agent.drafts, url));
      if (method === 'GET' && path === '/api/agent/runs') return json(paginate(agent.runs, url));
      const draft = /^\/api\/agent\/drafts\/([^/]+)\/(approve|reject)$/.exec(path);
      if (method === 'POST' && draft) {
        const index = agent.drafts.findIndex((d) => d.id === draft[1]);
        if (index < 0) return failure(409, 'DRAFT_NOT_AVAILABLE');
        if (draft[2] === 'approve' && agent.approveFailure) return agent.approveFailure.clone();
        agent.drafts.splice(index, 1);
        return draft[2] === 'reject' ? noContent() : json(message('sent1', { origin: 'agent' }));
      }
      return failure(404, 'NOT_FOUND');
    },
    inboxRoute: (method: string, url: string, body: string) => {
      const { inbox } = backend;
      const path = url.split('?')[0] as string;
      if (method === 'GET' && path === '/api/inbox') {
        return json({
          policyVersion: inbox.policyVersion,
          accepted: inbox.accepted,
          collecting: inbox.collecting,
          retentionDays: inbox.retentionDays,
          sealedAt: inbox.sealedAt,
          linkState: inbox.linkState,
        });
      }
      if (method === 'POST' && path === '/api/inbox/accept') {
        if ((JSON.parse(body) as { version: number }).version !== inbox.policyVersion) {
          return failure(409, 'ACCEPT_VERSION_OUTDATED');
        }
        inbox.accepted = true;
        return noContent();
      }
      // Sem aceite da versão vigente, nenhuma lista.
      if (!inbox.accepted) return failure(403, 'ACCEPT_REQUIRED');
      if (method === 'GET' && path === '/api/inbox/conversations') {
        return json(paginate(inbox.conversations, url));
      }
      const thread = /^\/api\/inbox\/conversations\/([^/]+)\/messages$/.exec(path);
      if (method === 'POST' && thread) {
        const id = decodeURIComponent(thread[1] as string);
        const input = JSON.parse(body) as { text: string; key: string };
        const known = inbox.messages.get(id);
        if (!known) return failure(404, 'NOT_FOUND');
        const failed = inbox.sendFailure;
        if (failed) return failed.clone();
        inbox.sent.push({ id, ...input });
        const created = message(`s${inbox.sent.length}`, {
          origin: 'platform',
          text: input.text,
          send: { state: inbox.sendState, ...(inbox.sendError && { error: inbox.sendError }) },
        });
        known.unshift(created);
        return json(created);
      }
      if (method === 'PUT' && path === '/api/inbox/retention') {
        const input = JSON.parse(body) as { days: number; confirm?: boolean };
        if (input.days < inbox.retentionDays && input.confirm !== true) {
          return failure(409, 'CONFIRMATION_REQUIRED');
        }
        inbox.retentionDays = input.days;
        return noContent();
      }
      if (method === 'DELETE' && path === '/api/inbox/history') {
        if ((JSON.parse(body) as { confirm?: boolean }).confirm !== true) {
          return failure(409, 'CONFIRMATION_REQUIRED');
        }
        inbox.conversations = [];
        inbox.messages.clear();
        inbox.contacts = [];
        inbox.media = [];
        return noContent();
      }
      if (method === 'GET' && thread) {
        const found = inbox.messages.get(decodeURIComponent(thread[1] as string));
        return found ? json(paginate(found, url)) : failure(404, 'NOT_FOUND');
      }
      if (method === 'GET' && path === '/api/inbox/contacts') {
        const only = new URL(url, 'http://x').searchParams.get('manual') === 'true';
        const all = inbox.contacts as { id: string; manual?: boolean }[];
        return json(paginate(only ? all.filter((c) => c.manual) : all, url));
      }
      const mark = /^\/api\/inbox\/contacts\/([^/]+)\/manual$/.exec(path);
      if (mark && (method === 'PUT' || method === 'DELETE')) {
        const id = decodeURIComponent(mark[1] as string);
        const known = (inbox.contacts as { id: string; manual?: boolean }[]).find((c) => c.id === id);
        const direct = (inbox.conversations as { contactId?: string; manual?: boolean }[]).find(
          (c) => c.contactId === id,
        );
        if (!known && !direct) return failure(404, 'NOT_FOUND');
        if (known) known.manual = method === 'PUT';
        if (direct) direct.manual = method === 'PUT';
        return noContent();
      }
      if (method === 'GET' && path === '/api/inbox/media') {
        const kind = new URL(url, 'http://x').searchParams.get('kind');
        return json(paginate(inbox.media.filter((item) => !kind || item.kind === kind), url));
      }
      const image = /^\/api\/inbox\/images\/([^/]+)$/.exec(path);
      if (method === 'GET' && image) {
        return inbox.images.has(decodeURIComponent(image[1] as string))
          ? new Response(new Blob(['imagem-sintetica'], { type: 'image/png' }))
          : failure(404, 'NOT_FOUND');
      }
      return failure(404, 'NOT_FOUND');
    },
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
      if (url.startsWith('/api/agent')) return backend.agentRoute(method, url, body);
      if (url.startsWith('/api/inbox')) return backend.inboxRoute(method, url, body);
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
