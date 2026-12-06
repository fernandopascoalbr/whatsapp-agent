// Passos comuns aos cenários. Todo acesso é ao projeto do cenário; nenhum valor de segredo vai para
// a linha de comando nem para a saída.
import { randomBytes, randomInt } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

export { sleep };

export const SERVICES = ['web', 'backend', 'evolution', 'postgres', 'appdb'];
export const EVENTS = ['messages.upsert', 'connection.update', 'sentinela.desconhecido'];

export function expect(condition, message) {
  if (!condition) throw new Error(message);
}

export function expectEqual(actual, expected, message) {
  const [a, b] = [actual, expected].map((value) => JSON.stringify(sorted(value)));
  expect(a === b, `${message}: obtido ${a}, esperado ${b}`);
}

/** Objetos com as chaves em ordem, para comparar sem depender dela. */
function sorted(value) {
  if (Array.isArray(value)) return value.map(sorted);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, sorted(value[key])]),
  );
}

const tail = (context, text) => context.redact(text).split('\n').slice(-40).join('\n');

/** Espera `check` devolver verdadeiro; devolve quanto demorou, em ms. */
export async function waitFor(description, check, timeoutMs, intervalMs = 500) {
  const started = Date.now();
  let last = '';
  while (Date.now() - started <= timeoutMs) {
    try {
      if (await check()) return Date.now() - started;
    } catch (error) {
      last = ` (${error.message})`;
    }
    await sleep(intervalMs);
  }
  throw new Error(`não ocorreu em ${timeoutMs / 1000} s: ${description}${last}`);
}

/** Comando `env:*` do projeto, medindo o tempo desde o fim da construção das imagens. */
export async function envCommand(context, name) {
  const started = Date.now();
  let built;
  let output = '';
  const result = await context.exec(process.execPath, ['infra/scripts/env.mjs', name], {
    onOutput: (chunk) => {
      output += chunk;
      if (built === undefined && output.includes('env: imagens construídas')) built = Date.now();
    },
  });
  return {
    code: result.code,
    output: context.redact(output || result.stdout + result.stderr),
    seconds: (Date.now() - started) / 1000,
    secondsAfterBuild: built === undefined ? undefined : (Date.now() - built) / 1000,
  };
}

export async function env(context, name) {
  const result = await envCommand(context, name);
  expect(result.code === 0, `env:${name} falhou (${result.code}):\n${tail(context, result.output)}`);
  return result;
}

export async function compose(context, ...args) {
  const result = await context.compose(args);
  expect(
    result.code === 0,
    `docker compose ${args.slice(0, 3).join(' ')} falhou:\n${tail(context, result.stderr)}`,
  );
  return result.stdout;
}

/** Situação do contêiner de uma parte. */
export async function container(context, service) {
  const id = (await compose(context, 'ps', '--all', '--quiet', service)).trim();
  expect(id, `${service}: sem contêiner`);
  const result = await context.docker(['inspect', '--format', '{{json .State}}', id]);
  expect(result.code === 0, `${service}: inspeção falhou`);
  const state = JSON.parse(result.stdout);
  return { status: state.Status, health: state.Health?.Status, startedAt: state.StartedAt };
}

/**
 * Toda rota protegida, exceto `GET /api/session`, leva o nome da conta que a tela mostra (004):
 * por padrão o do administrador; `account` informa o de outra conta.
 */
export async function api(context, method, path, { cookie, body, account, timeoutMs = 40_000 } = {}) {
  const started = Date.now();
  const name = account ?? (cookie && path !== '/api/session' ? context.administrator.name : undefined);
  const response = await fetch(`${context.baseUrl}${path}`, {
    method,
    headers: {
      ...(method !== 'GET' && { 'x-requested-with': 'whatsapp-agent' }),
      ...(body && { 'content-type': 'application/json' }),
      ...(cookie && { cookie }),
      ...(name && { 'x-account-name': name }),
    },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await response.text();
  let parsed = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    // Respostas sem corpo.
  }
  return { status: response.status, body: parsed, headers: response.headers, ms: Date.now() - started };
}

export const health = async (context) => (await api(context, 'GET', '/api/health')).body;

const cookieOf = (response) => response.headers.get('set-cookie').split(';')[0];

/** `pnpm admin:<ação>` pelo próprio script, sem terminal: uma linha por pedido. */
export async function admin(context, action, lines) {
  const result = await context.exec(process.execPath, ['infra/scripts/admin.mjs', action], {
    input: lines.map((line) => `${line}\n`).join(''),
  });
  return { code: result.code, output: result.stdout + result.stderr };
}

/** Comando do administrador que precisa funcionar, sem repetir a senha na saída. */
async function adminSucceeds(context, action, lines, password) {
  const { code, output } = await admin(context, action, lines);
  expect(code === 0, `admin:${action} falhou (${code}):\n${tail(context, output)}`);
  expect(!output.includes(password), `admin:${action} repetiu a senha na saída`);
}

export async function createAdministrator(context) {
  const { name, password } = context.administrator;
  await adminSucceeds(context, 'create', [name, password, password], password);
}

export async function recoverAdministrator(context, password) {
  await adminSucceeds(context, 'recover', [password, password], password);
  context.administrator.password = password;
}

export const signIn = (context, { name, password }) =>
  api(context, 'POST', '/api/session', { body: { name, password } });

/** Entra com uma conta (o administrador, se não informada) e devolve o cookie. */
export async function login(context, account = context.administrator) {
  const response = await signIn(context, account);
  expect(response.status === 200, `entrada na conta: ${response.status}`);
  return cookieOf(response);
}

/** Acesso de operador, somente em ambientes construídos com o código da 001 ou da 002. */
export async function operatorLogin(context) {
  const response = await api(context, 'POST', '/api/operator/session', {
    body: { secret: context.secrets.OPERATOR_SECRET },
  });
  expect(response.status === 204, `acesso de operador: ${response.status}`);
  return cookieOf(response);
}

export async function notices(context, cookie, account) {
  const response = await api(context, 'GET', '/api/whatsapp/notices', {
    cookie: cookie ?? (await login(context)),
    account,
  });
  expect(response.status === 200, `consulta de avisos: ${response.status}`);
  return response.body;
}

// Roda dentro do backend: a rota de avisos não é alcançável pela máquina. O segredo vem do ambiente
// do próprio contêiner.
const SENDER = `
const events = JSON.parse(process.argv[1]);
const instance = process.argv[2];
const results = await Promise.all(events.map(async (event, index) => {
  const started = Date.now();
  // Aviso de mensagem válido e sintético: só conta, pois ninguém aceitou a coleta.
  const data = event === 'messages.upsert'
    ? {
        key: { id: 'AV-' + Date.now() + '-' + index, remoteJid: '5500000000000@s.whatsapp.net', fromMe: false },
        messageType: 'conversation',
        messageTimestamp: Math.floor(Date.now() / 1000),
        message: { conversation: 'SENTINELA-CONTEUDO' },
      }
    : { texto: 'SENTINELA-CONTEUDO' };
  const response = await fetch('http://127.0.0.1:3000/webhooks/evolution', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-webhook-secret': process.env.WEBHOOK_SECRET },
    body: JSON.stringify({ event, instance, data, date_time: 'x' }),
    signal: AbortSignal.timeout(20000),
  });
  const body = await response.text();
  return { status: response.status, body, ms: Date.now() - started };
}));
process.stdout.write(JSON.stringify(results));
`;

/** Envia avisos sintéticos, todos ao mesmo tempo. */
export async function sendNotices(context, events, instance = 'operator') {
  const output = await compose(
    context,
    ...['exec', '-T', 'backend', 'node', '--input-type=module', '-e', SENDER],
    ...[JSON.stringify(events), instance],
  );
  return JSON.parse(output);
}

export async function sendConfirmed(context, events, instance) {
  const results = await sendNotices(context, events, instance);
  expect(
    results.every((result) => result.status === 200),
    `avisos não confirmados: ${results.map((result) => result.status).join(' ')}`,
  );
}

export const repeat = (count) => Array.from({ length: count }, (_, index) => EVENTS[index % 3]);

/**
 * `psql` dentro de uma parte. Sem `password`, pelo soquete local (uso administrativo); com ela, por
 * TCP ao `host` informado, com a senha só no ambiente.
 */
export function psql(context, service, { user, database, sql, host, password }) {
  const network = password === undefined ? [] : ['-e', 'PGPASSWORD'];
  return context.compose(
    [
      ...['exec', '-T', ...network, service, 'psql', '-w', '-U', user, '-d', database],
      ...(host ? ['-h', host] : []),
      ...['-v', 'ON_ERROR_STOP=1', '-tAc', sql],
    ],
    password === undefined ? undefined : { env: { ...context.env, PGPASSWORD: password } },
  );
}

/** Instrução que precisa funcionar, pelo soquete local. */
export async function query(context, sql, { service = 'appdb', user = 'app_backend', database = 'app' } = {}) {
  const result = await psql(context, service, { user, database, sql });
  expect(result.code === 0, `psql em ${service} falhou:\n${tail(context, result.stderr)}`);
  return result.stdout.trim();
}

/** O que uma subida reprovada não pode alterar: linhas, contas, versões e a senha do backend. */
export async function snapshot(context) {
  return {
    accounts: await query(
      context,
      "SELECT count(*), md5(string_agg(name || password_hash, ',' ORDER BY name)) FROM account",
    ),
    notices: await query(context, 'SELECT type, count, last_received_at FROM notice ORDER BY type'),
    versions: await query(context, 'SELECT version, name FROM schema_migration ORDER BY version'),
    password: await query(context, "SELECT rolpassword FROM pg_authid WHERE rolname = 'app_backend'", {
      user: 'appdb_admin',
      database: 'postgres',
    }),
  };
}

export async function logs(context, service) {
  return compose(context, 'logs', '--no-color', '--no-log-prefix', service);
}

/** Nenhum log, de nenhuma parte, contém segredo, nome de acesso, senha ou conteúdo dos avisos. */
export async function expectCleanLogs(context, ...extra) {
  const forbidden = [...Object.values(context.secrets), ...context.sensitive, 'SENTINELA', ...extra];
  for (const service of SERVICES) {
    const output = await logs(context, service);
    expect(
      !forbidden.some((value) => output.includes(value)),
      `logs de ${service} contêm um valor que não pode aparecer`,
    );
  }
}

export function check(context, name) {
  return context.exec(process.execPath, [`infra/scripts/check-${name}.mjs`]);
}

export async function expectCheck(context, name) {
  const result = await check(context, name);
  expect(result.code === 0, `check:${name} reprovou:\n${tail(context, result.stdout)}`);
  return result.stdout;
}

const OPERATIONS = {
  app: [
    'SELECT * FROM notice',
    'UPDATE notice SET count = 0',
    'DELETE FROM notice',
    'ALTER TABLE notice ADD COLUMN invasor text',
    'DROP TABLE notice',
  ],
  evolution: [
    'SELECT * FROM "Instance"',
    'UPDATE "Instance" SET name = \'invasor\'',
    'DELETE FROM "Instance"',
    'ALTER TABLE "Instance" ADD COLUMN invasor text',
    'DROP TABLE "Instance" CASCADE',
  ],
};

/**
 * Isolamento por credencial, nos dois sentidos, de dentro da rede de cada instância (sem depender
 * do isolamento de rede): toda tentativa com a credencial alheia é recusada na autenticação, e a
 * própria funciona pelo mesmo caminho (SC-012).
 */
export async function expectIsolation(context) {
  const { POSTGRES_PASSWORD: integration, APP_DB_PASSWORD: backend } = context.secrets;
  const targets = [
    {
      service: 'appdb',
      database: 'app',
      own: { user: 'app_backend', password: backend },
      count: 'SELECT count(*) FROM notice',
      foreign: [
        { user: 'evolution', password: integration },
        { user: 'app_backend', password: integration },
        { user: 'appdb_admin', password: integration },
        // O superusuário não tem senha: nenhuma credencial em uso o alcança pela rede.
        { user: 'appdb_admin', password: backend },
      ],
    },
    {
      service: 'postgres',
      database: 'evolution',
      own: { user: 'evolution', password: integration },
      count: 'SELECT count(*) FROM "Instance"',
      foreign: [
        { user: 'app_backend', password: backend },
        { user: 'evolution', password: backend },
      ],
    },
  ];
  let refused = 0;
  for (const { service, database, own, count, foreign } of targets) {
    const target = { database, host: service };
    const before = await psql(context, service, { ...target, ...own, sql: count });
    expect(before.code === 0, `controle positivo em ${service} falhou`);
    for (const credential of foreign) {
      for (const sql of OPERATIONS[database]) {
        const result = await psql(context, service, { ...target, ...credential, sql });
        expect(
          result.code !== 0 && /password authentication failed/.test(result.stderr),
          `${service}: ${credential.user} com senha alheia não foi recusado na autenticação`,
        );
        refused += 1;
      }
    }
    const after = await psql(context, service, { ...target, ...own, sql: count });
    expect(after.code === 0 && after.stdout === before.stdout, `${service}: dados mudaram`);
  }
  context.log(`isolamento: ${refused} tentativas recusadas na autenticação, controles positivos ok`);
}

/** Cada senha de banco está no ambiente somente das partes da própria instância. */
export async function expectEnvironments(context) {
  const allowed = {
    POSTGRES_PASSWORD: ['evolution', 'postgres'],
    APP_DB_PASSWORD: ['backend', 'appdb'],
  };
  for (const service of SERVICES) {
    const environment = await compose(context, 'exec', '-T', service, 'env');
    for (const [item, parts] of Object.entries(allowed)) {
      expect(
        environment.includes(context.secrets[item]) === parts.includes(service),
        `${service}: presença de ${item} diferente do esperado`,
      );
    }
  }
}

const CREATE_INSTANCE = `
const response = await fetch('http://evolution:8080/instance/create', {
  method: 'POST',
  headers: { apikey: process.env.EVOLUTION_API_KEY, 'content-type': 'application/json' },
  body: JSON.stringify({ instanceName: 'operator', integration: 'WHATSAPP-BAILEYS', qrcode: false }),
  signal: AbortSignal.timeout(30000),
});
process.exit(response.ok ? 0 : 1);
`;

const MARKER = '/evolution/instances/marcador-sintetico';

/**
 * Sobe o código real de uma entrega anterior no projeto do cenário. Devolve o commit já extraído em
 * uma pasta própria.
 */
export async function previousEnvironment(context, commit) {
  const archive = join(context.folder, 'anterior.tar');
  const folder = join(context.folder, 'anterior');
  mkdirSync(folder);
  const archived = await context.exec('git', ['archive', `--output=${archive}`, commit]);
  expect(archived.code === 0, `git archive de ${commit} falhou`);
  const extracted = await context.exec('tar', ['-xf', archive, '-C', folder]);
  expect(extracted.code === 0, 'extração do código anterior falhou');
  const old = ['--project-directory', folder, '-f', join(folder, 'compose.yaml')];
  await compose(context, ...old, 'up', '--build', '--detach', '--wait');
  context.log(`ambiente de ${commit} saudável`);
  // A reconstrução com o código atual tira o nome destas imagens; a limpeza as remove.
  await context.trackImages();
}

const integration = (context, sql) =>
  query(context, sql, { service: 'postgres', user: 'evolution', database: 'evolution' });

/** Instância `operator` sintética, sem conectar, e uma marca no volume da integração. */
export async function syntheticInstance(context) {
  const created = await context.compose([
    ...['exec', '-T', 'backend', 'node', '--input-type=module', '-e', CREATE_INSTANCE],
  ]);
  if (created.code !== 0) {
    // Sem rede, a Evolution pode não criar a instância: a linha sintética entra por SQL.
    await integration(
      context,
      `INSERT INTO "Instance" (id, name, "connectionStatus", "updatedAt")
       VALUES ('instancia-sintetica', 'operator', 'close', now())`,
    );
    context.log('instância sintética inserida por SQL');
  } else {
    context.log('instância sintética criada pela Evolution, sem conectar');
  }
  await compose(context, 'exec', '-T', 'evolution', 'sh', '-c', `echo sintetico > ${MARKER}`);
}

/** O que pertence à integração e não pode mudar. */
export async function integrationState(context) {
  const state = {
    instance: await integration(context, 'SELECT id, name FROM "Instance" ORDER BY name'),
    superuser: await integration(context, "SELECT rolsuper FROM pg_roles WHERE rolname = 'evolution'"),
    marker: await compose(context, 'exec', '-T', 'evolution', 'cat', MARKER),
  };
  expect(state.instance.includes('operator'), 'sem instância sintética');
  expectEqual(state.superuser, 't', 'superusuário da integração');
  return state;
}

export async function expectSessionReadable(context, cookie) {
  const session = await api(context, 'GET', '/api/whatsapp/session', { cookie });
  expect(
    session.status === 200 && session.body.state !== 'integration_unavailable',
    `a sessão da integração não é consultável: ${session.status}`,
  );
}

/** O segredo de operador que sobra no `.env` não abre nada, nem chega a alguma parte. */
export async function expectOperatorGone(context, oldCookie) {
  const secret = context.secrets.OPERATOR_SECRET;
  const entry = await api(context, 'POST', '/api/operator/session', { body: { secret } });
  expect(entry.status === 404, `a entrada de operador responde ${entry.status}`);
  const asPassword = await signIn(context, { name: context.administrator.name, password: secret });
  expect(asPassword.status === 401, `o segredo antigo vale como senha: ${asPassword.status}`);
  const kept = await api(context, 'GET', '/api/whatsapp/notices', { cookie: oldCookie });
  expect(kept.status === 401, `o acesso de operador antigo continua valendo: ${kept.status}`);
  for (const service of SERVICES) {
    const environment = await compose(context, 'exec', '-T', service, 'env');
    expect(!environment.includes(secret), `${service} ainda recebe o segredo antigo`);
  }
}

/** Instâncias da integração, pelos nomes. */
export async function instanceNames(context) {
  const rows = await integration(context, 'SELECT name FROM "Instance" ORDER BY name');
  return rows ? rows.split('\n') : [];
}

/** Instância criada direto na integração, como um resíduo que o backend não conhece. */
export async function createInstanceDirect(context, name) {
  const script = CREATE_INSTANCE.replace("'operator'", 'process.argv[1]');
  const result = await context.compose([
    ...['exec', '-T', 'backend', 'node', '--input-type=module', '-e', script, name],
  ]);
  expect(result.code === 0, `a integração não criou a instância ${name.slice(0, 3)}`);
}

/** Vínculos gravados, por situação, sem a conta. */
export const links = (context) =>
  query(context, 'SELECT link_name, link_state FROM connection WHERE link_name IS NOT NULL ORDER BY link_name');

/** Os mesmos volumes: nenhum é recriado. */
export async function volumeStamps(context, names) {
  const result = await context.docker([
    ...['volume', 'inspect', '--format', '{{.Name}} {{.CreatedAt}}'],
    ...names.map((volume) => `${context.project}_${volume}`),
  ]);
  expect(result.code === 0, 'volume ausente');
  return result.stdout;
}

/**
 * Conta comum criada pelo administrador, já com senha definitiva e com o acesso aberto. Devolve o
 * necessário para chamar a API em nome dela.
 */
export async function commonAccount(context, label, ownerCookie) {
  const account = context.account(label);
  const created = await api(context, 'POST', '/api/accounts', { cookie: ownerCookie, body: account });
  expect(created.status === 201, `criação de conta: ${created.status}`);
  const cookie = await login(context, account);
  const { password } = context.account(`${label}def`);
  const changed = await api(context, 'PUT', '/api/session/password', {
    cookie,
    account: account.name,
    body: { currentPassword: account.password, newPassword: password },
  });
  expect(changed.status === 204, `troca da senha provisória: ${changed.status}`);
  return { ...account, password, cookie };
}

/** A conexão com `operator` fica sem dono até o administrador ser criado e passa a ser dele (US3.3). */
export const ownership = (context) =>
  query(context, "SELECT link_name || '|' || link_state || '|' || (account_id IS NOT NULL) FROM connection");

// ---- Caixa de entrada (005): conteúdo sintético, avisos de mensagem e leitura pela API ----

/**
 * Valores únicos desta execução que nenhum log pode conter: texto, nome, número de 12 dígitos e
 * nome de grupo. Entram em `context.sensitive`, então `expectCleanLogs` já os procura.
 */
export function sentinels(context) {
  const tag = () => randomBytes(5).toString('hex').toUpperCase();
  const digits = () => `55${String(randomInt(0, 1e10)).padStart(10, '0')}`;
  const created = {
    text: `SENT-TEXTO-${tag()}`,
    name: `SENT-NOME-${tag()}`,
    number: digits(),
    group: `SENT-GRUPO-${tag()}`,
    groupId: `120363${String(randomInt(0, 1e10)).padStart(10, '0')}`,
  };
  for (const value of Object.values(created)) context.sensitive.add(value);
  return created;
}

/** PNG de 1x1 pixel, sintético. */
export const TINY_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

const futureSeconds = () => Math.floor(Date.now() / 1000) + 30;

/** `data` de um aviso `messages.upsert`: texto, grupo (`group`) ou imagem pequena (`image`). */
export function messageData({ id, number, group, text, name, fromMe = false, participant, image }) {
  const jid = group ? `${group}@g.us` : `${number}@s.whatsapp.net`;
  const data = {
    key: {
      id,
      remoteJid: jid,
      fromMe,
      ...(participant && { participant: `${participant}@s.whatsapp.net` }),
    },
    ...(name && { pushName: name }),
    messageType: image ? 'imageMessage' : 'conversation',
    messageTimestamp: futureSeconds(),
    message: image
      ? { imageMessage: { mimetype: 'image/png', fileLength: '70', caption: text }, base64: TINY_PNG }
      : { conversation: text },
  };
  return data;
}

// Roda dentro do backend, com o segredo do ambiente do contêiner. `pad` acrescenta bytes ao corpo.
const MESSAGE_SENDER = `
const [event, instance, raw, pad] = process.argv.slice(1);
const data = JSON.parse(raw);
if (Number(pad) > 0) data.pad = 'x'.repeat(Number(pad));
const response = await fetch('http://127.0.0.1:3000/webhooks/evolution', {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'x-webhook-secret': process.env.WEBHOOK_SECRET },
  body: JSON.stringify({ event, instance, data, date_time: 'x' }),
  signal: AbortSignal.timeout(30000),
});
await response.text();
process.stdout.write(String(response.status));
`;

/** Aviso de mensagem à instância; devolve o status HTTP do webhook. */
export async function sendMessage(context, instance, data, { event = 'messages.upsert', pad = 0 } = {}) {
  const output = await compose(
    context,
    ...['exec', '-T', 'backend', 'node', '--input-type=module', '-e', MESSAGE_SENDER],
    ...[event, instance, JSON.stringify(data), String(pad)],
  );
  return Number(output.trim());
}

// Chamada direta à Evolution real, de dentro do backend; devolve só o status.
const EVOLUTION_CALL = `
const [method, path, body] = process.argv.slice(1);
try {
  const response = await fetch('http://evolution:8080' + path, {
    method,
    headers: { apikey: process.env.EVOLUTION_API_KEY, 'content-type': 'application/json' },
    ...(body && { body }),
    signal: AbortSignal.timeout(25000),
  });
  await response.text();
  process.stdout.write(String(response.status));
} catch {
  process.stdout.write('0');
}
`;

export async function evolutionStatus(context, method, path, body) {
  const output = await compose(
    context,
    ...['exec', '-T', 'backend', 'node', '--input-type=module', '-e', EVOLUTION_CALL],
    ...[method, path, ...(body ? [JSON.stringify(body)] : [])],
  );
  return Number(output.trim());
}

/** Conteúdo de uma conta pela API: conversas e, de cada uma, as mensagens. */
export async function inboxContent(context, account) {
  const options = { cookie: account.cookie, account: account.name };
  const list = await api(context, 'GET', '/api/inbox/conversations?limit=50', options);
  expect(list.status === 200, `conversas: ${list.status}`);
  const conversations = [];
  for (const item of list.body.items) {
    const messages = await api(context, 'GET', `/api/inbox/conversations/${item.id}/messages?limit=50`, options);
    expect(messages.status === 200, `mensagens: ${messages.status}`);
    conversations.push({ ...item, messages: messages.body.items });
  }
  return conversations;
}

export const messageCount = async (context, account) =>
  (await inboxContent(context, account)).reduce((sum, item) => sum + item.messages.length, 0);

/** Provedor de IA simulado (compose.agent.yaml), alcançado de dentro do backend. */
export const AGENT_OVERRIDE = 'compose.yaml:infra/verify/compose.agent.yaml';

const SIMULATOR_CALL = `
const [method, path, body] = process.argv.slice(1);
const response = await fetch('http://provider:8080' + path, {
  method,
  ...(body && { body, headers: { 'content-type': 'application/json' } }),
  signal: AbortSignal.timeout(20000),
});
process.stdout.write(response.status === 204 ? '{}' : await response.text());
`;

export async function simulator(context, method, path, body) {
  const output = await compose(
    context,
    ...['exec', '-T', 'backend', 'node', '--input-type=module', '-e', SIMULATOR_CALL],
    ...[method, path, ...(body ? [JSON.stringify(body)] : [])],
  );
  return JSON.parse(output);
}
