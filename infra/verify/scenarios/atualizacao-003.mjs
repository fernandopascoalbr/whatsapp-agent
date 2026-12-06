// Atualização de um ambiente da 003: constrói o código real daquela entrega, cria administrador,
// conta comum e dados sintéticos e sobe o código atual sobre os mesmos volumes, sem editar o .env e
// sem novo pareamento (US3.1, US3.2, US3.6, SC-003 da 004).
import { readFileSync } from 'node:fs';
import {
  api,
  commonAccount,
  compose,
  createAdministrator,
  env,
  expect,
  expectCheck,
  expectCleanLogs,
  expectEnvironments,
  expectEqual,
  expectIsolation,
  health,
  integrationState,
  links,
  login,
  notices,
  previousEnvironment,
  repeat,
  sendConfirmed,
  syntheticInstance,
  volumeStamps,
  waitFor,
} from './common.mjs';

/** Merge da feature 003. */
const PREVIOUS = 'c814cba';
const VOLUMES = ['postgres_data', 'evolution_instances', 'backend_data', 'appdb_data'];

const counts = (read) =>
  Object.fromEntries(Object.entries(read.types).map(([type, entry]) => [type, entry.count]));

const sessionState = async (context, cookie, account) =>
  (await api(context, 'GET', '/api/whatsapp/session', { cookie, account })).body?.state;

export default async function scenario(context) {
  const file = readFileSync(context.envFile, 'utf8');
  await previousEnvironment(context, PREVIOUS);
  await createAdministrator(context);
  await syntheticInstance(context);
  const owner = await login(context);
  const common = await commonAccount(context, 'comum', owner);

  await sendConfirmed(context, repeat(7));
  await sendConfirmed(context, repeat(5));
  const before = await notices(context, owner);
  expectEqual(before.total, 12, 'avisos no ambiente anterior');
  const integrationBefore = await integrationState(context);
  const volumesBefore = await volumeStamps(context, VOLUMES);

  // Atualização: nenhuma edição de configuração, somente o comando de subida.
  await env(context, 'up');
  expectEqual(readFileSync(context.envFile, 'utf8'), file, '.env sem edição');
  context.log('código atual no ar sobre os mesmos volumes, sem editar o .env');
  expectEqual((await health(context)).administrator, 'present', 'administrador depois de atualizar');

  const admin = await login(context);
  expectEqual(await notices(context, admin), before, 'avisos do administrador');
  expectEqual(await integrationState(context), integrationBefore, 'instância do administrador');
  const linked = await links(context);
  expectEqual(linked, 'operator|linked', 'vínculo do administrador, sem novo pareamento');

  // A conta comum agora tem a própria área, vazia, sem os avisos do administrador.
  const own = await login(context, common);
  expectEqual(
    await notices(context, own, common.name),
    { total: 0, lastReceivedAt: null, types: {} },
    'avisos da conta comum',
  );
  expectEqual(await sessionState(context, own, common.name), 'disconnected', 'sessão da conta comum');

  // Um aviso novo do `operator` é contado para o administrador.
  await sendConfirmed(context, repeat(3));
  const after = await notices(context, admin);
  expectEqual(after.total, before.total + 3, 'avisos antigos mais os novos');
  expectEqual(
    counts(after),
    Object.fromEntries(Object.entries(counts(before)).map(([type, count]) => [type, count + 1])),
    'contagem por tipo',
  );
  expectEqual(
    (await notices(context, own, common.name)).total,
    0,
    'a conta comum não recebe os avisos do operator',
  );

  // Integração parada: indisponível; de volta, o mesmo vínculo, sem novo pareamento.
  const state = await sessionState(context, admin);
  await compose(context, 'stop', 'evolution');
  expectEqual(await sessionState(context, admin), 'integration_unavailable', 'integração parada');
  await compose(context, 'start', 'evolution');
  await waitFor(
    'integração de volta',
    async () => (await sessionState(context, admin)) === state,
    120_000,
    2000,
  );
  expectEqual(await links(context), linked, 'vínculo depois da volta da integração');
  expectEqual(await integrationState(context), integrationBefore, 'instância depois da volta');

  async function expectPreserved(moment) {
    expectEqual(await notices(context, await login(context)), after, `avisos ${moment}`);
    expectEqual(await integrationState(context), integrationBefore, `integração ${moment}`);
    expectEqual(await volumeStamps(context, VOLUMES), volumesBefore, `volumes ${moment}`);
    expectEqual(await links(context), linked, `vínculo ${moment}`);
  }
  await expectPreserved('depois de atualizar');
  await compose(context, 'restart', 'backend');
  await env(context, 'down');
  await env(context, 'up');
  await expectPreserved('depois de parar e subir');
  expect((await sessionState(context, await login(context))) === state, 'estado depois do ciclo');

  await expectIsolation(context);
  await expectEnvironments(context);
  await expectCheck(context, 'env');
  await expectCheck(context, 'secrets');
  await expectCheck(context, 'retention');
  await expectCleanLogs(context);
}
