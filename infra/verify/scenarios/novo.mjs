// Ambiente a partir de nada: preparação sem passo manual, administrador pela máquina, contas,
// isolamento, concorrência, ciclos de parada, conferências e limpeza (US2.3, US2.4, US2.11, US2.12,
// US2.15, US2.16 da 002; US1, US3.3, SC-004 da 003).
import {
  admin,
  api,
  check,
  compose,
  container,
  createAdministrator,
  env,
  expect,
  expectCheck,
  expectCleanLogs,
  expectEnvironments,
  expectEqual,
  expectIsolation,
  health,
  login,
  logs,
  notices,
  ownership,
  psql,
  query,
  recoverAdministrator,
  repeat,
  sendConfirmed,
  sendNotices,
  signIn,
} from './common.mjs';

const CONNECT = `require('net').connect({ host: 'appdb', port: 5432 })
  .on('connect', () => process.exit(0)).on('error', () => process.exit(7));
setTimeout(() => process.exit(7), 3000);`;

async function expectReach(context) {
  const published = JSON.parse(
    `[${(await compose(context, 'ps', '--format', 'json', 'appdb')).trim().split('\n').join(',')}]`,
  )
    .flat()
    .flatMap((service) => service.Publishers ?? [])
    .filter((publisher) => publisher.PublishedPort > 0);
  expect(published.length === 0, 'o appdb tem porta publicada na máquina');
  for (const [service, command, reaches] of [
    ['backend', ['node', '-e', CONNECT], true],
    ['evolution', ['node', '-e', CONNECT], false],
    ['web', ['nc', '-z', '-w', '3', 'appdb', '5432'], false],
    ['postgres', ['nc', '-z', '-w', '3', 'appdb', '5432'], false],
  ]) {
    const result = await context.compose(['exec', '-T', service, ...command]);
    expect(
      (result.code === 0) === reaches,
      `${service} ${reaches ? 'não alcança' : 'alcança'} o appdb`,
    );
  }
}

async function expectRetentionRejects(context, place, value) {
  const result = await check(context, 'retention');
  expect(result.code !== 0, `check:retention aprovou o dado plantado em ${place}`);
  expect(result.stdout.includes(place), `check:retention não indicou ${place}`);
  expect(!result.stdout.includes(value), 'check:retention imprimiu o valor plantado');
}

async function plantedData(context) {
  const value = 'VALOR-PLANTADO-7431';
  await query(context, `CREATE TABLE sentinela (valor text); INSERT INTO sentinela VALUES ('${value}')`);
  await expectRetentionRejects(context, 'app.public.sentinela', value);
  await query(context, 'DROP TABLE sentinela');

  await query(
    context,
    `ALTER TABLE notice DROP CONSTRAINT notice_type_check;
     INSERT INTO notice (type, count, last_received_at, connection_id)
       SELECT '${value}', 1, now(), id FROM connection`,
  );
  await expectRetentionRejects(context, 'app.public.notice.type', value);
  await query(
    context,
    `DELETE FROM notice WHERE type = '${value}';
     ALTER TABLE notice ADD CONSTRAINT notice_type_check
       CHECK (type IN ('messages.upsert', 'connection.update', 'other'))`,
  );
  await expectCheck(context, 'retention');
  context.log('retenção: dado plantado reprova indicando o local; removido, aprova');
}

/** Um erro que citaria o valor não chega ao log do armazenamento. */
async function silentErrors(context) {
  const value = 'VALOR-DUPLICADO-9127';
  const target = {
    user: 'app_backend',
    database: 'app',
    host: 'appdb',
    password: context.secrets.APP_DB_PASSWORD,
  };
  const result = await psql(context, 'appdb', {
    ...target,
    sql: `CREATE TEMP TABLE duplicada (valor text PRIMARY KEY);
          INSERT INTO duplicada VALUES ('${value}'); INSERT INTO duplicada VALUES ('${value}')`,
  });
  expect(result.code !== 0 && /duplicate key/.test(result.stderr), 'o erro não foi provocado');
  expect(!(await logs(context, 'appdb')).includes(value), 'o log do appdb citou o valor');
}

/** Operações reservadas ao administrador, com um corpo que passaria pela proteção de origem. */
const PROTECTED = [
  ['GET', '/api/whatsapp/session'],
  ['DELETE', '/api/whatsapp/session'],
  ['POST', '/api/whatsapp/session/pairing'],
  ['GET', '/api/whatsapp/notices'],
  ['GET', '/api/accounts'],
  ['POST', '/api/accounts', { name: 'intrusa', password: 'senha-sintetica-intrusa' }],
  ['PUT', '/api/accounts/status', { name: 'intrusa', status: 'disabled' }],
  ['PUT', '/api/accounts/password', { name: 'intrusa', password: 'senha-sintetica-intrusa' }],
];

async function expectRefused(context, cookie, status, code, { account, only = PROTECTED } = {}) {
  for (const [method, path, body] of only) {
    const response = await api(context, method, path, { cookie, body, account });
    expect(
      response.status === status && response.body?.error?.code === code,
      `${method} ${path}: ${response.status} ${response.body?.error?.code}, esperado ${status} ${code}`,
    );
  }
}

const accountCount = (context) => query(context, 'SELECT count(*) FROM account');

/** Saudável sem administrador, avisos contados antes dele e criação única pela máquina. */
async function firstAdministrator(context) {
  const state = await health(context);
  expectEqual(state.administrator, 'missing', 'administrador antes de ser criado');
  await expectRefused(context, undefined, 401, 'UNAUTHORIZED');
  // Sem conexão alguma, o aviso de `operator` adota a sessão preservada, sem dono (004).
  await sendConfirmed(context, repeat(100));
  expectEqual(await ownership(context), 'operator|linked|false', 'conexão adotada sem dono');
  const unknown = await sendNotices(context, repeat(2), `wa-${'b'.repeat(32)}`);
  expect(unknown.every((result) => result.status === 404), 'aviso de instância desconhecida aceito');

  await createAdministrator(context);
  expectEqual((await health(context)).administrator, 'present', 'administrador depois de criado');
  expectEqual(await ownership(context), 'operator|linked|true', 'conexão entregue ao administrador');
  const counted = await notices(context);
  expectEqual(counted.total, 100, '100 avisos simultâneos, antes do administrador');
  expectEqual(
    Object.fromEntries(Object.entries(counted.types).map(([type, entry]) => [type, entry.count])),
    { 'messages.upsert': 34, 'connection.update': 33, other: 33 },
    'contagem por tipo',
  );

  const { name, password } = context.account('outroadm');
  const repeated = await admin(context, 'create', [name, password, password]);
  expect(
    repeated.code === 1 && repeated.output.includes('já existe um administrador'),
    `segunda criação: ${repeated.code}`,
  );
  expectEqual(await accountCount(context), '1', 'contas depois da segunda criação');
  context.log('sem administrador: saudável e contando; criado uma única vez pela máquina, que recebe a conexão');
  return counted;
}

/** Conta comum criada pelo administrador: a própria área de WhatsApp, mais nada do que é dele. */
async function commonAccount(context) {
  const owner = await login(context);
  const account = context.account('comum');
  const created = await api(context, 'POST', '/api/accounts', { cookie: owner, body: account });
  expect(created.status === 201, `criação de conta: ${created.status}`);

  const cookie = await login(context, account);
  await expectRefused(context, cookie, 403, 'PASSWORD_CHANGE_REQUIRED', { account: account.name });
  // Cabeçalho ausente ou de outra conta: nada é lido nem alterado.
  const swapped = await api(context, 'GET', '/api/whatsapp/session', { cookie });
  expect(
    swapped.status === 409 && swapped.body?.error?.code === 'ACCOUNT_CHANGED',
    `cabeçalho de outra conta: ${swapped.status}`,
  );
  const { password } = context.account('definitiva');
  const changed = await api(context, 'PUT', '/api/session/password', {
    cookie,
    account: account.name,
    body: { currentPassword: account.password, newPassword: password },
  });
  expect(changed.status === 204, `troca da senha provisória: ${changed.status}`);
  const administrative = PROTECTED.filter(([, path]) => path.startsWith('/api/accounts'));
  await expectRefused(context, cookie, 403, 'FORBIDDEN', { account: account.name, only: administrative });
  const own = await api(context, 'GET', '/api/whatsapp/session', { cookie, account: account.name });
  expect(own.status === 200, `área de WhatsApp da conta comum: ${own.status}`);
  expectEqual(
    await notices(context, cookie, account.name),
    { total: 0, lastReceivedAt: null, types: {} },
    'avisos da conta comum sem conexão',
  );
  expectEqual(await accountCount(context), '2', 'contas depois das recusas');
  context.log(`conta comum recusada nas ${administrative.length} operações do administrador`);
}

/** Nome bloqueado por senhas erradas e recuperado pela máquina, sem reiniciar o backend. */
async function blockAndRecover(context) {
  const cookie = await login(context);
  const { name, password } = context.administrator;
  const wrong = context.account('errada').password;
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    const response = await signIn(context, { name, password: wrong });
    expect(response.status === 401, `senha errada ${attempt}: ${response.status}`);
  }
  const blocked = await signIn(context, { name, password });
  expect(
    blocked.status === 429 && blocked.body?.error?.code === 'TRY_LATER',
    `nome bloqueado: ${blocked.status}`,
  );

  const { startedAt } = await container(context, 'backend');
  await recoverAdministrator(context, context.account('recuperada').password);
  expectEqual((await container(context, 'backend')).startedAt, startedAt, 'o backend não reiniciou');
  const ended = await api(context, 'GET', '/api/session', { cookie });
  expect(ended.status === 401, `acesso anterior à recuperação: ${ended.status}`);
  const old = await signIn(context, { name, password });
  expect(old.status === 401, `senha anterior: ${old.status}`);
  await login(context);
  context.log('bloqueado por cinco falhas; recuperado com o backend no ar');
}

/** Um acesso vencido que o descarte não apagou reprova a conferência. */
async function plantedExpiredAccess(context) {
  const place = 'app.public.access.expires_at';
  await expectCheck(context, 'retention');
  // O descarte do backend roda a cada 60 s e pode apagar a linha antes da conferência.
  let result;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    await query(
      context,
      `INSERT INTO access (token_hash, account_id, created_at, expires_at)
       SELECT decode(repeat('ab', 32), 'hex'), id, now() - interval '40 hours',
         now() - interval '32 hours' FROM account WHERE role = 'administrator'
       ON CONFLICT DO NOTHING`,
    );
    result = await check(context, 'retention');
    if (result.stdout.includes(place)) break;
  }
  expect(result.code !== 0 && result.stdout.includes(place), 'acesso vencido não reprovou');
  await query(context, "DELETE FROM access WHERE token_hash = decode(repeat('ab', 32), 'hex')");
  await expectCheck(context, 'retention');
  context.log('retenção: contas aprovadas; acesso vencido há mais de 24 h reprova');
}

export default async function scenario(context) {
  const first = await env(context, 'up');
  context.log(`subida de volume vazio: ${Math.round(first.seconds)} s`);
  for (const service of ['web', 'backend', 'evolution', 'postgres', 'appdb']) {
    const state = await context.compose(['ps', '--format', '{{.Health}}', service]);
    expect(state.stdout.trim() === 'healthy', `${service} não está saudável`);
  }
  expectEqual((await health(context)).storage, 'available', 'armazenamento na consulta pública');

  await expectReach(context);
  await expectEnvironments(context);

  const counted = await firstAdministrator(context);
  context.log('100 avisos simultâneos somaram 100');
  await commonAccount(context);
  await blockAndRecover(context);

  await expectIsolation(context);

  for (let cycle = 1; cycle <= 10; cycle += 1) {
    await env(context, 'down');
    const up = await env(context, 'up');
    expectEqual(await notices(context), counted, `contagens após o ciclo ${cycle}`);
    context.log(`ciclo ${cycle} de parar e subir: preservado (subida em ${Math.round(up.seconds)} s)`);
  }

  await login(context);
  await expectCheck(context, 'env');
  await expectCheck(context, 'secrets');
  await plantedExpiredAccess(context);
  await plantedData(context);
  await silentErrors(context);
  await expectCleanLogs(context);

  await env(context, 'clean');
  await env(context, 'up');
  expectEqual((await health(context)).administrator, 'missing', 'sem contas após a limpeza');
  await createAdministrator(context);
  expectEqual(await notices(context), { total: 0, lastReceivedAt: null, types: {} }, 'vazio');
}
