// Atualização de um ambiente da 002: constrói o código real daquela entrega, cria dados sintéticos e
// sobe o código atual sobre os mesmos volumes, sem editar o .env, onde o segredo de operador sobra
// (US3, FR-022, SC-003 da 003).
import { readFileSync } from 'node:fs';
import {
  compose,
  createAdministrator,
  env,
  expect,
  expectCheck,
  expectCleanLogs,
  expectEnvironments,
  expectEqual,
  expectIsolation,
  expectOperatorGone,
  expectSessionReadable,
  health,
  integrationState,
  login,
  notices,
  operatorLogin,
  previousEnvironment,
  query,
  repeat,
  sendConfirmed,
  syntheticInstance,
} from './common.mjs';

/** Merge da feature 002. */
const PREVIOUS = 'c8ed978';
const OLD_ITEMS = [
  'OPERATOR_SECRET',
  'EVOLUTION_API_KEY',
  'WEBHOOK_SECRET',
  'POSTGRES_PASSWORD',
  'APP_DB_PASSWORD',
  'WEB_PORT',
];
const VOLUMES = ['postgres_data', 'evolution_instances', 'backend_data', 'appdb_data'];

/** Os mesmos volumes: nenhum é recriado. */
async function volumes(context) {
  const names = VOLUMES.map((volume) => `${context.project}_${volume}`);
  const result = await context.docker([
    ...['volume', 'inspect', '--format', '{{.Name}} {{.CreatedAt}}', ...names],
  ]);
  expect(result.code === 0, 'volume ausente');
  return result.stdout;
}

const rows = (context) =>
  query(context, 'SELECT type, count, last_received_at FROM notice ORDER BY type');

const counts = (read) =>
  Object.fromEntries(Object.entries(read.types).map(([type, entry]) => [type, entry.count]));

export default async function scenario(context) {
  context.legacySecret('OPERATOR_SECRET');
  context.writeEnvFile(OLD_ITEMS);
  const file = readFileSync(context.envFile, 'utf8');
  await previousEnvironment(context, PREVIOUS);
  await syntheticInstance(context);

  await sendConfirmed(context, repeat(7));
  await sendConfirmed(context, repeat(5));
  const operator = await operatorLogin(context);
  const before = await notices(context, operator);
  expectEqual(before.total, 12, 'avisos no ambiente anterior');
  const stored = await rows(context);
  const integrationBefore = await integrationState(context);
  const volumesBefore = await volumes(context);

  // Atualização: nenhuma edição de configuração, somente o comando de subida.
  await env(context, 'up');
  expectEqual(readFileSync(context.envFile, 'utf8'), file, '.env sem edição');
  context.log('código atual no ar sobre os mesmos volumes, sem editar o .env');
  expectEqual((await health(context)).administrator, 'missing', 'administrador logo após atualizar');
  expectEqual(await rows(context), stored, 'avisos antes do administrador');
  await sendConfirmed(context, repeat(3));

  await createAdministrator(context);
  const after = await notices(context);
  expectEqual(after.total, before.total + 3, 'avisos antigos mais os novos');
  expectEqual(
    counts(after),
    Object.fromEntries(Object.entries(counts(before)).map(([type, count]) => [type, count + 1])),
    'contagem por tipo',
  );
  await expectOperatorGone(context, operator);

  async function expectPreserved(moment) {
    expectEqual(await notices(context), after, `avisos ${moment}`);
    expectEqual(await integrationState(context), integrationBefore, `integração ${moment}`);
    expectEqual(await volumes(context), volumesBefore, `volumes ${moment}`);
  }
  await expectPreserved('depois da atualização');
  await expectSessionReadable(context, await login(context));
  await compose(context, 'restart', 'backend');
  await env(context, 'down');
  await env(context, 'up');
  await expectPreserved('depois de parar e subir');

  await expectIsolation(context);
  await expectEnvironments(context);
  await expectCheck(context, 'env');
  await expectCheck(context, 'secrets');
  await expectCheck(context, 'retention');
  await expectCleanLogs(context);
}
