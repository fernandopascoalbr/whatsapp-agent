// Atualização de um ambiente da 005: constrói o código real daquela entrega, guarda conteúdo da caixa de
// entrada e sobe o código atual sobre os mesmos volumes. O agente nasce desligado; sem `AI_TOKEN_KEY` a função
// de token indica "chave ausente" e o ambiente segue de pé; com a chave, o token é aceito (US7.4).
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { SECRETS } from '../../scripts/preflight.mjs';
import {
  AGENT_OVERRIDE,
  api,
  commonAccount,
  createAdministrator,
  env,
  expect,
  expectCheck,
  expectCleanLogs,
  expectEnvironments,
  expectEqual,
  expectIsolation,
  health,
  inboxContent,
  integrationState,
  links,
  login,
  messageData,
  notices,
  previousEnvironment,
  repeat,
  sendConfirmed,
  sendMessage,
  sentinels,
  syntheticInstance,
  volumeStamps,
} from './common.mjs';

/** Merge da feature 005. */
const PREVIOUS = '453ece4';
const VOLUMES = ['postgres_data', 'evolution_instances', 'backend_data', 'appdb_data'];
const INSTANCE = 'operator';

export default async function scenario(context) {
  // O ambiente anterior não conhece a chave; o `.env` desta atualização nasce sem ela.
  const key = context.secrets.AI_TOKEN_KEY;
  delete context.env.AI_TOKEN_KEY;
  delete context.secrets.AI_TOKEN_KEY;
  context.writeEnvFile([...SECRETS, 'WEB_PORT']);
  context.env.COMPOSE_FILE = AGENT_OVERRIDE;
  const file = readFileSync(context.envFile, 'utf8');
  expect(!file.includes('AI_TOKEN_KEY'), 'o .env de partida contém AI_TOKEN_KEY');

  await previousEnvironment(context, PREVIOUS);
  await createAdministrator(context);
  await syntheticInstance(context);
  const owner = await login(context);
  const admin = { ...context.administrator, cookie: owner };
  const common = await commonAccount(context, 'comum', owner);
  await sendConfirmed(context, repeat(4));
  const integrationBefore = await integrationState(context);
  const volumesBefore = await volumeStamps(context, VOLUMES);
  const linked = await links(context);

  // Conteúdo guardado no ambiente anterior, depois do aceite da 005.
  const accepted = await api(context, 'POST', '/api/inbox/accept', {
    cookie: admin.cookie,
    account: admin.name,
    body: { version: 1 },
  });
  expect(accepted.status === 204, `aceite da caixa: ${accepted.status}`);
  const sent = sentinels(context);
  const message = messageData({ id: 'ANTES-005', number: sent.number, name: sent.name, text: sent.text });
  expectEqual(await sendMessage(context, INSTANCE, message), 200, 'mensagem no ambiente anterior');
  const before = await notices(context, owner);
  const boxBefore = await inboxContent(context, admin);
  expectEqual(boxBefore.length, 1, 'conversas antes de atualizar');

  // Atualização sem a chave: nenhuma edição de configuração.
  await env(context, 'up');
  expectEqual(readFileSync(context.envFile, 'utf8'), file, '.env sem edição');
  expectEqual((await health(context)).administrator, 'present', 'administrador depois de atualizar');
  const after = { ...admin, cookie: await login(context) };
  expectEqual(await notices(context, after.cookie), before, 'avisos preservados');
  expectEqual(await links(context), linked, 'vínculo preservado');
  expectEqual(await integrationState(context), integrationBefore, 'instância preservada');
  expectEqual(await volumeStamps(context, VOLUMES), volumesBefore, 'volumes preservados');
  const boxAfter = await inboxContent(context, after);
  expectEqual(boxAfter.length, 1, 'conversas preservadas');
  expectEqual(boxAfter[0].messages.map((item) => item.text), boxBefore[0].messages.map((item) => item.text), 'mensagens preservadas');
  expect(
    (await inboxContent(context, { ...common, cookie: await login(context, common) })).length === 0,
    'a conta comum herdou conteúdo',
  );

  // Agente desligado e função de token: "chave ausente".
  const call = (method, path, body) =>
    api(context, method, path, { cookie: after.cookie, account: after.name, ...(body && { body }) });
  const overview = (await call('GET', '/api/agent')).body;
  expect(overview.enabled === false && overview.accepted === false, 'o agente deveria nascer desligado e sem aceite');
  expectEqual(overview.pendingCount, 0, 'rascunhos pendentes na atualização');
  expectEqual((await call('GET', '/api/agent/credentials')).body.available, false, 'chave ausente indicada');
  const token = `sk-sent-${randomBytes(12).toString('hex')}`;
  context.sensitive.add(token);
  const refused = await call('PUT', '/api/agent/credentials/anthropic', { token });
  expectEqual([refused.status, refused.body?.error?.code], [503, 'AI_KEY_MISSING'], 'token sem a chave');
  const noKey = await call('PUT', '/api/agent', {
    enabled: true,
    provider: 'anthropic',
    mode: 'approval',
    timezone: 'UTC',
    windows: Array.from({ length: 7 }, () => [{ start: 0, end: 1440 }]),
  });
  expectEqual([noKey.status, noKey.body?.error?.code], [409, 'AGENT_NOT_READY'], 'ligar sem token');

  // A chave entra no .env (única edição) e o token passa a funcionar.
  context.setSecret('AI_TOKEN_KEY', key);
  await env(context, 'up');
  const session = { ...after, cookie: await login(context) };
  const again = (method, path, body) =>
    api(context, method, path, { cookie: session.cookie, account: session.name, ...(body && { body }) });
  expectEqual((await again('GET', '/api/agent/credentials')).body.available, true, 'chave presente indicada');
  const saved = await again('PUT', '/api/agent/credentials/anthropic', { token });
  expect(saved.status === 204, `token com a chave: ${saved.status} ${saved.body?.error?.code}`);
  expectEqual((await inboxContent(context, session))[0].messages.length, 1, 'conteúdo depois da chave');

  await expectIsolation(context);
  await expectEnvironments(context);
  // O compose de produção é conferido sem o serviço simulado, que só existe nos testes.
  const override = context.env.COMPOSE_FILE;
  delete context.env.COMPOSE_FILE;
  await expectCheck(context, 'env');
  context.env.COMPOSE_FILE = override;
  await expectCheck(context, 'secrets');
  await expectCheck(context, 'retention');
  await expectCleanLogs(context, token);
}
