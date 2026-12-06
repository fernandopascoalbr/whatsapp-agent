// Atualização de um ambiente da 004: constrói o código real daquela entrega, cria administrador,
// conta comum, vínculo simulado e avisos, e sobe o código atual sobre os mesmos volumes, sem editar
// o .env. Nada é coletado até o aceite; só o que chega depois dele é guardado (US6.1 a US6.3, FR-019).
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
  waitFor,
} from './common.mjs';

/** Merge da feature 004. */
const PREVIOUS = 'd8f0c81';
const VOLUMES = ['postgres_data', 'evolution_instances', 'backend_data', 'appdb_data'];
const INSTANCE = 'operator';

const sessionState = async (context, cookie, account) =>
  (await api(context, 'GET', '/api/whatsapp/session', { cookie, account })).body?.state;

const overview = async (context, account) =>
  (await api(context, 'GET', '/api/inbox', { cookie: account.cookie, account: account.name })).body;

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
  const linked = await links(context);

  // Atualização: nenhuma edição de configuração, somente o comando de subida.
  await env(context, 'up');
  expectEqual(readFileSync(context.envFile, 'utf8'), file, '.env sem edição');
  context.log('código atual no ar sobre os mesmos volumes, sem editar o .env');
  expectEqual((await health(context)).administrator, 'present', 'administrador depois de atualizar');

  const admin = { ...context.administrator, cookie: await login(context) };
  expectEqual(await notices(context, admin.cookie), before, 'avisos do administrador');
  expectEqual(await links(context), linked, 'vínculo do administrador, sem novo pareamento');
  expectEqual(await integrationState(context), integrationBefore, 'instância do administrador');
  const own = { ...common, cookie: await login(context, common) };
  expect(own.cookie, 'a conta comum não entrou com a mesma senha');

  // Nenhuma conexão coleta antes do aceite; o aviso de mensagem só conta.
  for (const account of [admin, own]) {
    const view = await overview(context, account);
    expect(!view.accepted && !view.collecting, `conexão de ${account.name} coleta sem aceite`);
  }
  const sent = sentinels(context);
  const early = messageData({ id: 'ANTES-1', number: sent.number, name: sent.name, text: sent.text });
  expectEqual(await sendMessage(context, INSTANCE, early), 200, 'aviso de mensagem antes do aceite');
  const counted = await notices(context, admin.cookie);
  expectEqual(counted.total, before.total + 1, 'o aviso de mensagem só conta');
  expectEqual((await inboxContent(context, admin)).length, 0, 'conteúdo guardado sem aceite');

  // Aceite pela API: só o que chega depois é guardado.
  const accepted = await api(context, 'POST', '/api/inbox/accept', {
    cookie: admin.cookie,
    account: admin.name,
    body: { version: 1 },
  });
  expect(accepted.status === 204, `aceite: ${accepted.status}`);
  const late = messageData({ id: 'DEPOIS-1', number: sent.number, name: sent.name, text: sent.text });
  expectEqual(await sendMessage(context, INSTANCE, late), 200, 'aviso de mensagem depois do aceite');
  const box = await inboxContent(context, admin);
  expectEqual(box.length, 1, 'conversas depois do aceite');
  expectEqual(box[0].messages.length, 1, 'só a mensagem posterior ao aceite é guardada');
  expectEqual((await inboxContent(context, own)).length, 0, 'a conta comum não herda conteúdo');

  // Integração parada: a plataforma segue de pé; de volta, o mesmo vínculo e o conteúdo guardado.
  const state = await sessionState(context, admin.cookie);
  await compose(context, 'stop', 'evolution');
  expectEqual(await sessionState(context, admin.cookie), 'integration_unavailable', 'integração parada');
  expectEqual((await health(context)).administrator, 'present', 'plataforma sem a integração');
  await compose(context, 'start', 'evolution');
  await waitFor(
    'integração de volta',
    async () => (await sessionState(context, admin.cookie)) === state,
    120_000,
    2000,
  );
  expectEqual(await links(context), linked, 'vínculo depois da volta da integração');
  expectEqual(await integrationState(context), integrationBefore, 'instância depois da volta');
  expectEqual(await volumeStamps(context, VOLUMES), volumesBefore, 'volumes preservados');
  expectEqual((await inboxContent(context, admin))[0].messages.length, 1, 'conteúdo depois da volta');

  await expectIsolation(context);
  await expectEnvironments(context);
  await expectCheck(context, 'env');
  await expectCheck(context, 'secrets');
  await expectCheck(context, 'retention');
  await expectCleanLogs(context);
}
