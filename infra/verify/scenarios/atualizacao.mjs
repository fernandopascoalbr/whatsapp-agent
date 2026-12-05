// Atualização de um ambiente da 001: constrói o código real daquela entrega, cria dados sintéticos e
// sobe o código atual sobre os mesmos volumes, acrescentando um item de configuração (US2.1, US2.2,
// US2.11, US2.14, FR-022, SC-005, SC-012).
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  api,
  compose,
  container,
  env,
  expect,
  expectCheck,
  expectCleanLogs,
  expectEnvironments,
  expectEqual,
  expectIsolation,
  health,
  login,
  notices,
  psql,
  query,
  repeat,
  sendConfirmed,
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
const MARKER = '/evolution/instances/marcador-sintetico';

const CREATE_INSTANCE = `
const response = await fetch('http://evolution:8080/instance/create', {
  method: 'POST',
  headers: { apikey: process.env.EVOLUTION_API_KEY, 'content-type': 'application/json' },
  body: JSON.stringify({ instanceName: 'operator', integration: 'WHATSAPP-BAILEYS', qrcode: false }),
  signal: AbortSignal.timeout(30000),
});
process.exit(response.ok ? 0 : 1);
`;

async function previousSource(context) {
  const archive = join(context.folder, 'anterior.tar');
  const folder = join(context.folder, 'anterior');
  mkdirSync(folder);
  const archived = await context.exec('git', ['archive', `--output=${archive}`, PREVIOUS]);
  expect(archived.code === 0, `git archive de ${PREVIOUS} falhou`);
  const extracted = await context.exec('tar', ['-xf', archive, '-C', folder]);
  expect(extracted.code === 0, 'extração do código anterior falhou');
  return folder;
}

const integration = (context, sql) =>
  query(context, sql, { service: 'postgres', user: 'evolution', database: 'evolution' });

/** O que pertence à integração e não pode mudar. */
async function integrationState(context) {
  return {
    instance: await integration(context, 'SELECT id, name FROM "Instance" ORDER BY name'),
    superuser: await integration(context, "SELECT rolsuper FROM pg_roles WHERE rolname = 'evolution'"),
    marker: await compose(context, 'exec', '-T', 'evolution', 'cat', MARKER),
  };
}

const legacyChecksum = async (context) =>
  (await compose(context, 'exec', '-T', 'backend', 'sha256sum', '/data/notices.json')).split(' ')[0];

export default async function scenario(context) {
  // Ambiente anterior: os itens de configuração daquela entrega, sem o novo.
  context.writeEnvFile(OLD_ITEMS);
  const folder = await previousSource(context);
  const old = ['--project-directory', folder, '-f', join(folder, 'compose.yaml')];
  await compose(context, ...old, 'up', '--build', '--detach', '--wait');
  context.log(`ambiente de ${PREVIOUS} saudável`);
  // A reconstrução com o código atual tira o nome destas imagens; a limpeza as remove.
  await context.trackImages();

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

  await sendConfirmed(context, repeat(7));
  await sendConfirmed(context, repeat(5));
  const before = await notices(context);
  expectEqual(before.total, 12, 'avisos no ambiente anterior');
  const checksum = await legacyChecksum(context);
  const integrationBefore = await integrationState(context);
  expect(integrationBefore.instance.includes('operator'), 'sem instância sintética');
  expectEqual(integrationBefore.superuser, 't', 'superusuário da integração');

  // Atualização: somente o item novo e o comando de subida.
  context.writeEnvFile([...OLD_ITEMS, 'APP_DB_PASSWORD']);
  await env(context, 'up');
  context.log('código atual no ar sobre os mesmos volumes');

  async function expectPreserved(moment) {
    expectEqual(await notices(context), before, `avisos ${moment}`);
    expectEqual(await legacyChecksum(context), checksum, `arquivo antigo ${moment}`);
    expectEqual(await integrationState(context), integrationBefore, `integração ${moment}`);
  }
  await expectPreserved('depois da atualização');
  const cookie = await login(context);
  const session = await api(context, 'GET', '/api/whatsapp/session', { cookie });
  expect(
    session.status === 200 && session.body.state !== 'integration_unavailable',
    'a sessão da integração não é consultável depois da atualização',
  );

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
