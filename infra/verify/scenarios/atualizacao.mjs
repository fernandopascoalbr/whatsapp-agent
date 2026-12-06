// Atualização de um ambiente da 001: constrói o código real daquela entrega, cria dados sintéticos e
// sobe o código atual sobre os mesmos volumes, acrescentando um item de configuração (US2.1, US2.2,
// US2.11, US2.14, FR-022, SC-005, SC-012 da 002). O acesso de operador dá lugar ao administrador,
// criado depois da atualização (FR-022 da 003).
import {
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
  expectOperatorGone,
  expectSessionReadable,
  health,
  integrationState,
  login,
  notices,
  operatorLogin,
  ownership,
  previousEnvironment,
  psql,
  repeat,
  sendConfirmed,
  syntheticInstance,
  waitFor,
} from './common.mjs';

/** Merge da feature 001. */
const PREVIOUS = 'ca4af61';
const OLD_ITEMS = [
  'OPERATOR_SECRET',
  'EVOLUTION_API_KEY',
  'WEBHOOK_SECRET',
  'POSTGRES_PASSWORD',
  'WEB_PORT',
];

const legacyChecksum = async (context) =>
  (await compose(context, 'exec', '-T', 'backend', 'sha256sum', '/data/notices.json')).split(' ')[0];

export default async function scenario(context) {
  // Ambiente anterior: os itens de configuração daquela entrega, sem os posteriores.
  context.legacySecret('OPERATOR_SECRET');
  context.writeEnvFile(OLD_ITEMS);
  await previousEnvironment(context, PREVIOUS);
  await syntheticInstance(context);

  await sendConfirmed(context, repeat(7));
  await sendConfirmed(context, repeat(5));
  const operator = await operatorLogin(context);
  const before = await notices(context, operator);
  expectEqual(before.total, 12, 'avisos no ambiente anterior');
  const checksum = await legacyChecksum(context);
  const integrationBefore = await integrationState(context);

  // Atualização: somente o item novo e o comando de subida.
  context.writeEnvFile([...OLD_ITEMS, 'APP_DB_PASSWORD']);
  await env(context, 'up');
  context.log('código atual no ar sobre os mesmos volumes');
  expectEqual((await health(context)).administrator, 'missing', 'administrador logo após atualizar');
  expectEqual(await ownership(context), 'operator|linked|false', 'conexão antes do administrador');
  await createAdministrator(context);
  expectEqual(await ownership(context), 'operator|linked|true', 'conexão do administrador criado depois');
  await expectOperatorGone(context, operator);

  async function expectPreserved(moment) {
    expectEqual(await notices(context), before, `avisos ${moment}`);
    expectEqual(await legacyChecksum(context), checksum, `arquivo antigo ${moment}`);
    expectEqual(await integrationState(context), integrationBefore, `integração ${moment}`);
  }
  await expectPreserved('depois da atualização');
  await expectSessionReadable(context, await login(context));

  await env(context, 'down');
  await env(context, 'up');
  await expectPreserved('depois de parar e subir');
  await compose(context, 'restart', 'backend');
  await waitFor('backend saudável', async () => (await container(context, 'backend')).health === 'healthy', 60_000);
  await expectPreserved('depois de reiniciar o backend');

  await expectIsolation(context);
  await expectEnvironments(context);
  await login(context);
  await expectCheck(context, 'env');
  await expectCheck(context, 'secrets');
  await expectCheck(context, 'retention');

  // Troca da senha do armazenamento pelo procedimento documentado.
  const previous = context.secrets.APP_DB_PASSWORD;
  context.setSecret('APP_DB_PASSWORD', `${previous.slice(0, 20)}trocada${previous.slice(20, 40)}`);
  await env(context, 'rotate');
  const target = { user: 'app_backend', database: 'app', host: 'appdb', sql: 'SELECT 1' };
  const accepted = await psql(context, 'appdb', { ...target, password: context.secrets.APP_DB_PASSWORD });
  expect(accepted.code === 0, 'a senha nova não vale');
  const refused = await psql(context, 'appdb', { ...target, password: previous });
  expect(
    refused.code !== 0 && /password authentication failed/.test(refused.stderr),
    'a senha antiga continua valendo',
  );
  expectEqual((await health(context)).storage, 'available', 'armazenamento depois da troca');
  await expectPreserved('depois da troca de senha');
  await expectCleanLogs(context, previous);
}
