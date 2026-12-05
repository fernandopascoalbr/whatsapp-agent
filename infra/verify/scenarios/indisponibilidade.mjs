// Armazenamento fora com o ambiente no ar, reinício do backend sem ele e registro antigo ilegível
// (US2.7, US2.8, US2.9, US2.13, SC-007).
import {
  api,
  compose,
  container,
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
  sleep,
  waitFor,
} from './common.mjs';

const storageIs = (context, value) => async () => (await health(context)).storage === value;
const healthy = (context) => async () => (await container(context, 'backend')).health === 'healthy';

/** Tudo o que precisa continuar valendo com o armazenamento fora. */
async function expectDegraded(context, cookie) {
  const state = await api(context, 'GET', '/api/health');
  expect(state.ms < 4000, `consulta pública levou ${state.ms} ms`);
  expectEqual(state.body.backend, 'available', 'backend');
  expectEqual(state.body.storage, 'unavailable', 'armazenamento');
  expect(state.body.whatsappIntegration === 'available', 'a integração deixou o próprio estado');

  const fresh = await login(context);
  for (const access of [cookie ?? fresh, fresh]) {
    const session = await api(context, 'GET', '/api/whatsapp/session', { cookie: access });
    expect(
      session.status === 200 && session.body.state !== 'integration_unavailable',
      `sessão: ${session.status}`,
    );
  }
  const read = await api(context, 'GET', '/api/whatsapp/notices', { cookie: fresh });
  expect(read.status === 503 && read.body?.error?.code === 'STORAGE_UNAVAILABLE', 'consulta de avisos');
  expect(read.ms <= 4000, `consulta de avisos levou ${read.ms} ms`);
  const sent = await sendNotices(context, repeat(6));
  for (const result of sent) {
    expect(
      result.status === 503 && result.body.includes('STORAGE_UNAVAILABLE'),
      `aviso confirmado sem armazenamento: ${result.status}`,
    );
    expect(result.ms <= 4000, `aviso levou ${result.ms} ms`);
  }
  context.log(`degradado: consulta de avisos em ${read.ms} ms, avisos em até ${Math.max(...sent.map((r) => r.ms))} ms`);
}

async function outage(context, down, back, name) {
  const cookie = await login(context);
  const before = await notices(context, cookie);
  const { startedAt } = await container(context, 'backend');

  await compose(context, down, 'appdb');
  const seen = await waitFor('indisponível na consulta pública', storageIs(context, 'unavailable'), 10_000);
  await expectDegraded(context, cookie);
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
  expectEqual(await notices(context, cookie), before, 'avisos depois da volta');
  context.log(`${name}: visto fora em ${seen} ms, recuperado em ${recovered} ms`);
}

async function restartWithoutStorage(context) {
  const before = await notices(context);
  await compose(context, 'stop', 'appdb');
  await compose(context, 'restart', 'backend');
  await waitFor('backend responde', async () => (await health(context))?.backend === 'available', 30_000);
  await expectDegraded(context);
  await sleep(10_000);
  expect((await container(context, 'backend')).health !== 'healthy', 'saudável sem preparar');

  const returned = Date.now();
  await compose(context, 'start', 'appdb');
  await waitFor('saudável sozinho', healthy(context), 30_000);
  const recovered = Date.now() - returned;
  expect(recovered <= 30_000, `recuperação levou ${recovered} ms`);
  expectEqual(await notices(context), before, 'avisos depois da volta');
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
  expectEqual(await notices(context), LEGACY, 'importação depois de corrigida a causa');
  await env(context, 'down');
  await env(context, 'up');
  expectEqual(await notices(context), LEGACY, 'importação repetida');
  context.log('corrigida a causa, importou uma única vez');
}

export default async function scenario(context) {
  await env(context, 'up');
  await sendConfirmed(context, repeat(9));

  await outage(context, 'stop', 'start', 'armazenamento parado');
  await outage(context, 'pause', 'unpause', 'armazenamento congelado');
  await restartWithoutStorage(context);
  await expectCleanLogs(context);

  await unreadableLegacy(context);
}
