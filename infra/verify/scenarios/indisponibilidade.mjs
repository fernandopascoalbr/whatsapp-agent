// Armazenamento fora com o ambiente no ar, reinício do backend sem ele e registro antigo ilegível
// (US2.7, US2.8, US2.9, US2.13, SC-007 da 002). Sem armazenamento nada protegido é autorizado e o
// comando do administrador não tem efeito (US2 da 003).
import {
  admin,
  api,
  compose,
  container,
  createAdministrator,
  env,
  envCommand,
  expect,
  expectCleanLogs,
  expectEqual,
  health,
  login,
  logs,
  notices,
  query,
  repeat,
  sendConfirmed,
  sendNotices,
  signIn,
  sleep,
  waitFor,
} from './common.mjs';

const storageIs = (context, value) => async () => (await health(context)).storage === value;
const healthy = (context) => async () => (await container(context, 'backend')).health === 'healthy';

/** Resposta de recusa por armazenamento fora, dentro do prazo. */
function expectUnavailable(response, what) {
  expect(
    response.status === 503 && response.body?.error?.code === 'STORAGE_UNAVAILABLE',
    `${what} sem armazenamento: ${response.status} ${response.body?.error?.code}`,
  );
  expect(response.ms <= 4000, `${what} levou ${response.ms} ms`);
}

/** Tudo o que precisa continuar valendo com o armazenamento fora. */
async function expectDegraded(context, cookie) {
  const state = await api(context, 'GET', '/api/health');
  expect(state.ms < 4000, `consulta pública levou ${state.ms} ms`);
  expectEqual(state.body.backend, 'available', 'backend');
  expectEqual(state.body.storage, 'unavailable', 'armazenamento');
  expectEqual(state.body.administrator, 'unknown', 'administrador');
  expect(state.body.whatsappIntegration === 'available', 'a integração deixou o próprio estado');

  expectUnavailable(await signIn(context, context.administrator), 'entrada na conta');
  for (const [method, path] of [
    ['GET', '/api/session'],
    ['GET', '/api/whatsapp/session'],
    ['POST', '/api/whatsapp/session/pairing'],
    ['GET', '/api/whatsapp/notices'],
  ]) {
    expectUnavailable(await api(context, method, path, { cookie }), `${method} ${path}`);
  }
  const sent = await sendNotices(context, repeat(6));
  for (const result of sent) {
    expect(
      result.status === 503 && result.body.includes('STORAGE_UNAVAILABLE'),
      `aviso confirmado sem armazenamento: ${result.status}`,
    );
    expect(result.ms <= 4000, `aviso levou ${result.ms} ms`);
  }
  context.log(`degradado: recusas com 503, avisos em até ${Math.max(...sent.map((r) => r.ms))} ms`);
}

/** O comando do administrador falha sem efeito enquanto não há armazenamento. */
async function expectCommandRefused(context) {
  const { password } = context.account('semarmazenamento');
  const result = await admin(context, 'recover', [password, password]);
  expect(
    result.code === 1 && result.output.includes('armazenamento não preparado ou indisponível'),
    `admin:recover sem armazenamento: ${result.code}`,
  );
  return password;
}

async function outage(context, down, back, name) {
  const cookie = await login(context);
  const before = await notices(context, cookie);
  const { startedAt } = await container(context, 'backend');

  await compose(context, down, 'appdb');
  const seen = await waitFor('indisponível na consulta pública', storageIs(context, 'unavailable'), 10_000);
  await expectDegraded(context, cookie);
  const refused = await expectCommandRefused(context);
  await sleep(8000);
  expectEqual((await container(context, 'backend')).health, 'healthy', 'saúde do backend');

  const returned = Date.now();
  await compose(context, back, 'appdb');
  await waitFor('recuperado', storageIs(context, 'available'), 30_000);
  const recovered = Date.now() - returned;
  expect(recovered <= 30_000, `recuperação levou ${recovered} ms`);
  expectEqual((await container(context, 'backend')).startedAt, startedAt, 'o backend não reiniciou');
  expectEqual((await container(context, 'backend')).health, 'healthy', 'saúde após a volta');
  // Nada recusado é gravado depois.
  await sleep(5000);
  expectEqual(await notices(context, cookie), before, 'avisos depois da volta, no mesmo acesso');
  const never = await signIn(context, { name: context.administrator.name, password: refused });
  expect(never.status === 401, `a senha do comando recusado vale: ${never.status}`);
  await login(context);
  context.log(`${name}: visto fora em ${seen} ms, recuperado em ${recovered} ms`);
}

async function restartWithoutStorage(context) {
  const cookie = await login(context);
  const before = await notices(context, cookie);
  await compose(context, 'stop', 'appdb');
  await compose(context, 'restart', 'backend');
  await waitFor('backend responde', async () => (await health(context))?.backend === 'available', 30_000);
  await expectDegraded(context, cookie);
  await sleep(10_000);
  expect((await container(context, 'backend')).health !== 'healthy', 'saudável sem preparar');

  const returned = Date.now();
  await compose(context, 'start', 'appdb');
  await waitFor('saudável sozinho', healthy(context), 30_000);
  const recovered = Date.now() - returned;
  expect(recovered <= 30_000, `recuperação levou ${recovered} ms`);
  expectEqual(await notices(context, cookie), before, 'avisos depois da volta, no mesmo acesso');
  context.log(`reinício sem armazenamento: saudável ${recovered} ms depois da volta`);
}

const AT = '2026-01-01T12:00:00.000Z';
const LEGACY = { total: 5, lastReceivedAt: AT, types: { other: { count: 5, lastReceivedAt: AT } } };

/** Volume antigo com o registro sem permissão de leitura para o usuário do backend. */
async function unreadableLegacy(context) {
  await env(context, 'clean');
  const volume = `${context.project}_backend_data`;
  const created = await context.docker([
    ...['volume', 'create', '--label', `com.docker.compose.project=${context.project}`],
    ...['--label', 'com.docker.compose.volume=backend_data', volume],
  ]);
  expect(created.code === 0, 'criação do volume antigo falhou');
  const asRoot = async (command) => {
    const result = await context.docker([
      ...['run', '--rm', '--network', 'none', '--user', 'root', '-v', `${volume}:/data`],
      ...['--entrypoint', 'sh', 'postgres:17.12-alpine3.24', '-c', command],
    ]);
    expect(result.code === 0, 'preparo do registro antigo falhou');
    return result.stdout;
  };
  await asRoot(`printf '%s' '${JSON.stringify(LEGACY)}' > /data/notices.json && chmod 000 /data/notices.json`);

  const failed = await envCommand(context, 'up');
  expect(failed.code !== 0, 'a subida teve sucesso com o registro ilegível');
  expect(failed.secondsAfterBuild <= 180, `a falha levou ${failed.secondsAfterBuild} s`);
  expect(/backend/.test(failed.output), 'a falha não identifica o backend');
  expect(
    (await logs(context, 'backend')).includes('storage pending (legacy notices unreadable)'),
    'causa não registrada',
  );
  expectEqual(
    await query(context, 'SELECT version FROM schema_migration ORDER BY version'),
    '1',
    'importação marcada sem ter sido feita',
  );
  context.log(`registro ilegível: subida reprovada em ${Math.round(failed.secondsAfterBuild)} s`);

  await asRoot('chmod 644 /data/notices.json');
  await env(context, 'up');
  await createAdministrator(context);
  expectEqual(await notices(context), LEGACY, 'importação depois de corrigida a causa');
  await env(context, 'down');
  await env(context, 'up');
  expectEqual(await notices(context), LEGACY, 'importação repetida');
  context.log('corrigida a causa, importou uma única vez');
}

export default async function scenario(context) {
  await env(context, 'up');
  await createAdministrator(context);
  await sendConfirmed(context, repeat(9));

  await outage(context, 'stop', 'start', 'armazenamento parado');
  await outage(context, 'pause', 'unpause', 'armazenamento congelado');
  await restartWithoutStorage(context);
  await expectCleanLogs(context);

  await unreadableLegacy(context);
}
