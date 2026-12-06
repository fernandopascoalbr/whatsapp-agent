// Caixa de entrada na Evolution real, sem número (005): duas contas pareiam, aceitam e recebem
// mensagens sintéticas só nas próprias caixas; repetição, envio, grupo, redefinição, desativação,
// apagar tudo, retenção e erros forçados. Nenhum QR code é lido e nenhum aparelho é pareado.
import {
  api,
  commonAccount,
  compose,
  createAdministrator,
  env,
  evolutionStatus,
  expect,
  expectCheck,
  expectCleanLogs,
  expectEqual,
  inboxContent,
  instanceNames,
  login,
  messageCount,
  messageData,
  psql,
  query,
  sentinels,
  sendMessage,
  syntheticInstance,
  waitFor,
} from './common.mjs';

const VERSION = 1;

/** Pareamento sem número; com `accept`, o aceite vai junto do início do vínculo. */
async function pair(context, account, { accept = false } = {}) {
  const response = await api(context, 'POST', '/api/whatsapp/session/pairing', {
    cookie: account.cookie,
    account: account.name,
    ...(accept && { body: { inboxVersion: VERSION } }),
  });
  expect(response.status === 200, `pareamento: ${response.status} ${response.body?.error?.code}`);
}

const linkOf = (context, account) =>
  query(
    context,
    `SELECT c.link_name FROM connection c JOIN account a ON a.id = c.account_id WHERE a.name = '${account.name}'`,
  );

const overview = async (context, account) => {
  const response = await api(context, 'GET', '/api/inbox', { cookie: account.cookie, account: account.name });
  expect(response.status === 200, `visão da caixa: ${response.status}`);
  return response.body;
};

const call = (context, account, method, path, body) =>
  api(context, method, path, { cookie: account.cookie, account: account.name, ...(body && { body }) });

let counter = 0;
const nextId = () => `ID-${Date.now().toString(36)}-${(counter += 1)}`;

export default async function scenario(context) {
  await env(context, 'up');
  await createAdministrator(context);
  await syntheticInstance(context);
  const owner = await login(context);
  const admin = { ...context.administrator, cookie: owner };
  const first = await commonAccount(context, 'primeira', owner);
  const second = await commonAccount(context, 'segunda', owner);
  const sent = sentinels(context);
  const other = sentinels(context);

  // Antes do aceite nada é coletado; o aceite é por conta.
  await pair(context, first, { accept: true });
  await pair(context, second);
  let view = await overview(context, second);
  expect(!view.accepted && !view.collecting, 'a segunda coleta sem aceite');
  const accepted = await call(context, second, 'POST', '/api/inbox/accept', { version: VERSION });
  expect(accepted.status === 204, `aceite: ${accepted.status}`);
  view = await overview(context, second);
  expect(view.accepted && view.collecting, 'a segunda não coleta depois do aceite');
  const names = [await linkOf(context, first), await linkOf(context, second)];
  context.log('duas contas pareadas e com aceite, sem número');

  // Mensagens sintéticas só nas próprias caixas; a repetição não duplica.
  const textId = nextId();
  const direct = messageData({ id: textId, number: sent.number, name: sent.name, text: sent.text });
  expectEqual(await sendMessage(context, names[0], direct), 200, 'aviso de texto');
  expectEqual(await sendMessage(context, names[0], direct), 200, 'aviso repetido');
  const image = messageData({ id: nextId(), number: sent.number, name: sent.name, text: sent.text, image: true });
  expectEqual(await sendMessage(context, names[0], image), 200, 'aviso de imagem');
  const group = messageData({
    id: nextId(),
    group: sent.groupId,
    participant: other.number,
    name: sent.group,
    text: sent.text,
  });
  expectEqual(await sendMessage(context, names[0], group), 200, 'aviso de grupo');
  const foreign = messageData({ id: nextId(), number: other.number, name: other.name, text: other.text });
  expectEqual(await sendMessage(context, names[1], foreign), 200, 'aviso da segunda');

  const firstBox = await inboxContent(context, first);
  const secondBox = await inboxContent(context, second);
  expectEqual(firstBox.length, 2, 'conversas da primeira (individual e grupo)');
  expectEqual(firstBox.map((item) => item.kind).sort(), ['direct', 'group'], 'tipos das conversas');
  const directBox = firstBox.find((item) => item.kind === 'direct');
  expectEqual(directBox.messages.length, 2, 'mensagens da individual (texto e imagem, sem duplicar)');
  expect(directBox.messages.some((item) => item.image?.state === 'stored'), 'a imagem não foi guardada');
  expectEqual(secondBox.length, 1, 'conversas da segunda');
  expect(
    !JSON.stringify(secondBox).includes(sent.text) && !JSON.stringify(firstBox).includes(other.text),
    'conteúdo atravessou de uma caixa para outra',
  );
  context.log('conteúdo só na caixa certa; repetição sem duplicar');

  // Envio pela plataforma a instância não conectada: recusado sem acionar a integração, e o texto
  // sentinela atravessa a Evolution real e falha com causa estável. O nome do grupo também é
  // consultado na Evolution real, que não o conhece.
  const reply = await call(context, first, 'POST', `/api/inbox/conversations/${directBox.id}/messages`, {
    text: sent.text,
    key: '11111111-1111-4111-8111-111111111111',
  });
  const refused = reply.status === 409 && reply.body?.error?.code === 'SESSION_NOT_CONNECTED';
  const failed = reply.status === 200 && ['failed', 'unconfirmed'].includes(reply.body?.send?.state);
  expect(refused || failed, `envio a instância não conectada: ${reply.status} ${reply.body?.error?.code}`);
  const crossing = await evolutionStatus(context, 'POST', `/message/sendText/${names[0]}`, {
    number: sent.number,
    text: sent.text,
  });
  expect(crossing === 0 || crossing >= 400, `a Evolution aceitou o texto: ${crossing}`);
  const groupLookup = await evolutionStatus(
    context,
    'GET',
    `/group/findGroupInfos/${names[0]}?groupJid=${sent.groupId}@g.us`,
  );
  expect(groupLookup === 0 || groupLookup >= 400, `a Evolution conhece o grupo sintético: ${groupLookup}`);
  const groupBox = (await inboxContent(context, first)).find((item) => item.kind === 'group');
  expect(groupBox && groupBox.name !== sent.group, 'o grupo sem nome ganhou o nome sintético');
  context.log('envio e nome de grupo atravessaram a Evolution real sem conteúdo no retorno');

  const base = await messageCount(context, first);

  // Erros forçados. Nenhuma instrução cita sentinela: o log do armazenamento fica limpo.
  const duplicate = await psql(context, 'appdb', {
    user: 'app_backend',
    database: 'app',
    sql: 'INSERT INTO message SELECT * FROM message LIMIT 1',
  });
  expect(duplicate.code !== 0, 'a duplicata por psql foi aceita');
  expectEqual(await sendMessage(context, names[0], { texto: 'sem chave' }), 400, 'aviso malformado');
  expectEqual(
    await sendMessage(context, names[0], direct, { pad: 25 * 1024 * 1024 }),
    413,
    'corpo de 25 MB',
  );
  const unlinked = `wa-${'b'.repeat(32)}`;
  expectEqual(await sendMessage(context, unlinked, direct), 404, 'instância sem vínculo');
  await compose(context, 'stop', 'appdb');
  expectEqual(
    await sendMessage(context, names[0], messageData({ id: nextId(), number: sent.number, text: sent.text })),
    503,
    'aviso com o armazenamento parado',
  );
  const down = await call(context, first, 'GET', '/api/inbox');
  expect([401, 503].includes(down.status), `consulta com o armazenamento parado: ${down.status}`);
  await compose(context, 'start', 'appdb');
  await waitFor('armazenamento de volta', async () => (await call(context, first, 'GET', '/api/inbox')).status === 200, 60_000);
  expectEqual(await messageCount(context, first), base, 'nada foi guardado no 503');
  context.log('erros forçados com os códigos esperados');

  // Desativar e reativar: nada novo é guardado enquanto desativada; reativar retoma.
  const before = await messageCount(context, first);
  const disabled = await api(context, 'PUT', '/api/accounts/status', {
    cookie: owner,
    body: { name: first.name, status: 'disabled' },
  });
  expect(disabled.status === 204, `desativação: ${disabled.status}`);
  expectEqual(
    await sendMessage(context, names[0], messageData({ id: nextId(), number: sent.number, text: sent.text })),
    200,
    'aviso com a conta desativada',
  );
  const enabled = await api(context, 'PUT', '/api/accounts/status', {
    cookie: owner,
    body: { name: first.name, status: 'active' },
  });
  expect(enabled.status === 204, `reativação: ${enabled.status}`);
  first.cookie = await login(context, first);
  expectEqual(await messageCount(context, first), before, 'conteúdo guardado com a conta desativada');
  expectEqual(
    await sendMessage(context, names[0], messageData({ id: nextId(), number: sent.number, text: sent.text })),
    200,
    'aviso depois de reativar',
  );
  expectEqual(await messageCount(context, first), before + 1, 'a coleta não foi retomada');
  context.log('desativada não coleta; reativada retoma só o que chega depois');

  // Redefinir sela: a conta nova entra com a caixa vazia e o administrador não lê nada.
  const reset = await api(context, 'PUT', '/api/accounts/password', {
    cookie: owner,
    body: { name: second.name, password: context.account('provisoria').password },
  });
  expect(reset.status === 204, `redefinição: ${reset.status}`);
  const peek = await api(context, 'GET', '/api/inbox/conversations', { cookie: owner, account: second.name });
  expect(peek.status !== 200, `o administrador leu a caixa de outra conta: ${peek.status}`);
  expectEqual((await inboxContent(context, admin)).length, 0, 'caixa do administrador');
  const fresh = context.account('nova');
  const renew = await api(context, 'PUT', '/api/accounts/password', {
    cookie: owner,
    body: { name: second.name, password: fresh.password },
  });
  expect(renew.status === 204, `nova redefinição: ${renew.status}`);
  const provisional = await login(context, { name: second.name, password: fresh.password });
  const definitive = context.account('definitiva').password;
  const changed = await api(context, 'PUT', '/api/session/password', {
    cookie: provisional,
    account: second.name,
    body: { currentPassword: fresh.password, newPassword: definitive },
  });
  expect(changed.status === 204, `senha definitiva: ${changed.status}`);
  const renewed = { name: second.name, cookie: await login(context, { name: second.name, password: definitive }) };
  expect(!(await overview(context, renewed)).collecting, 'a coleta continuou depois da redefinição');
  await pair(context, renewed, { accept: true });
  expectEqual((await inboxContent(context, renewed)).length, 0, 'a conta nova entra com a caixa vazia');
  expectEqual(
    (await instanceNames(context)).length,
    3,
    'instâncias: operator, primeira e renovada (a da redefinida foi removida)',
  );

  // Retenção: reduzir pede confirmação e o conteúdo vencido é descartado em até 90 s.
  const old = nextId();
  expectEqual(
    await sendMessage(context, names[0], messageData({ id: old, number: other.number, name: other.name, text: other.text })),
    200,
    'aviso a vencer',
  );
  const total = await messageCount(context, first);
  await query(context, `UPDATE message SET at = now() - interval '3 days' WHERE external_id = '${old}'`);
  const unconfirmed = await call(context, first, 'PUT', '/api/inbox/retention', { days: 1 });
  expect(
    unconfirmed.status === 409 && unconfirmed.body?.error?.code === 'CONFIRMATION_REQUIRED',
    `redução sem confirmação: ${unconfirmed.status}`,
  );
  expectEqual((await overview(context, first)).retentionDays, 30, 'retenção após recusa');
  const reduced = await call(context, first, 'PUT', '/api/inbox/retention', { days: 1, confirm: true });
  expect(reduced.status === 204, `redução: ${reduced.status}`);
  const purged = await waitFor('descarte do vencido', async () => (await messageCount(context, first)) === total - 1, 90_000, 3000);
  context.log(`descarte observado em ${Math.round(purged / 1000)} s`);

  // Apagar tudo: pede confirmação; depois a caixa fica vazia e o conteúdo some.
  const refusedErase = await call(context, first, 'DELETE', '/api/inbox/history', {});
  expect(refusedErase.status === 409, `apagar sem confirmação: ${refusedErase.status}`);
  const erased = await call(context, first, 'DELETE', '/api/inbox/history', { confirm: true });
  expect(erased.status === 204, `apagar tudo: ${erased.status}`);
  expectEqual((await inboxContent(context, first)).length, 0, 'caixa depois de apagar tudo');
  await waitFor(
    'conteúdo apagado do armazenamento',
    async () =>
      (await query(
        context,
        `SELECT count(*) FROM message m JOIN connection c ON c.id = m.connection_id
         JOIN account a ON a.id = c.account_id WHERE a.name = '${first.name}'`,
      )) === '0',
    90_000,
    3000,
  );

  await expectCheck(context, 'env');
  await expectCheck(context, 'secrets');
  await expectCheck(context, 'retention');
  await expectCleanLogs(context, ...Object.values(sent), ...Object.values(other));
}
