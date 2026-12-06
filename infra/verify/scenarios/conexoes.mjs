// WhatsApp por conta na Evolution real, sem número: pareamento de duas contas, avisos só na conta
// certa, desconexão e redefinição que removem a instância, resíduo criado direto na integração
// (US1, US2, SC-001, SC-002, SC-004 da 004). Nenhum QR code é lido e nenhum aparelho é pareado.
import {
  api,
  commonAccount,
  createAdministrator,
  createInstanceDirect,
  env,
  expect,
  expectCheck,
  expectCleanLogs,
  expectEqual,
  instanceNames,
  links,
  login,
  notices,
  query,
  repeat,
  sendConfirmed,
  sendNotices,
  syntheticInstance,
  waitFor,
} from './common.mjs';

const ORPHAN = `wa-${'0123456789abcdef'.repeat(2)}`;

/** Pareamento sem número: a conexão passa a existir e a instância a ser da própria conta. */
async function pair(context, account) {
  const response = await api(context, 'POST', '/api/whatsapp/session/pairing', {
    cookie: account.cookie,
    account: account.name,
  });
  expect(
    response.status === 200 && response.body?.state === 'connecting',
    `pareamento: ${response.status} ${response.body?.error?.code}`,
  );
}

/** Nome do vínculo da conta, só para o cenário; nada disso vai ao log. */
const linkOf = (context, account) =>
  query(
    context,
    `SELECT c.link_name FROM connection c JOIN account a ON a.id = c.account_id WHERE a.name = '${account.name}'`,
  );

const stateOf = async (context, account) =>
  (await api(context, 'GET', '/api/whatsapp/session', { cookie: account.cookie, account: account.name }))
    .body?.state;

export default async function scenario(context) {
  await env(context, 'up');
  await createAdministrator(context);
  await syntheticInstance(context);
  const owner = await login(context);
  const admin = { ...context.administrator, cookie: owner };
  const first = await commonAccount(context, 'primeira', owner);
  const second = await commonAccount(context, 'segunda', owner);

  // Duas contas pareiam, cada uma na própria instância; o administrador segue com `operator`.
  await pair(context, first);
  await pair(context, second);
  const names = [await linkOf(context, first), await linkOf(context, second)];
  expect(names.every((name) => /^wa-[0-9a-f]{32}$/.test(name)), 'vínculo fora do formato');
  expect(names[0] !== names[1], 'as duas contas dividem a instância');
  expectEqual(await instanceNames(context), ['operator', ...names].sort(), 'instâncias da integração');
  expectEqual(await stateOf(context, first), 'connecting', 'estado da primeira conta');
  expectEqual(await stateOf(context, admin), 'disconnected', 'estado do administrador');
  context.log('duas contas pareadas em instâncias distintas, sem número');

  // Avisos sintéticos só na conta certa. A Evolution real também avisa a própria criação da
  // instância: conta-se a diferença.
  const total = async (account) => (await notices(context, account.cookie, account.name)).total;
  const start = [await total(first), await total(second), await total(admin)];
  await sendConfirmed(context, repeat(4), names[0]);
  await sendConfirmed(context, repeat(2), names[1]);
  await sendConfirmed(context, repeat(1), 'operator');
  expectEqual(await total(first), start[0] + 4, 'avisos da primeira');
  expectEqual(await total(second), start[1] + 2, 'avisos da segunda');
  expectEqual(await total(admin), start[2] + 1, 'avisos do administrador');
  const unknown = await sendNotices(context, repeat(2), `wa-${'a'.repeat(32)}`);
  expect(unknown.every((result) => result.status === 404), 'aviso de instância desconhecida aceito');

  // Resíduo: instância `wa-` criada direto some em até 90 s; as vigentes ficam.
  await createInstanceDirect(context, ORPHAN);
  expect((await instanceNames(context)).includes(ORPHAN), 'resíduo não criado');
  const gone = await waitFor(
    'resíduo removido',
    async () => !(await instanceNames(context)).includes(ORPHAN),
    90_000,
    2000,
  );
  expectEqual(await instanceNames(context), ['operator', ...names].sort(), 'instâncias depois do resíduo');
  context.log(`resíduo removido em ${Math.round(gone / 1000)} s; vigentes e operator permanecem`);

  // Desconectar remove a instância da conta e só dela.
  const removed = await api(context, 'DELETE', '/api/whatsapp/session', {
    cookie: first.cookie,
    account: first.name,
  });
  expect(removed.status === 204, `desconexão: ${removed.status}`);
  expectEqual(await instanceNames(context), ['operator', names[1]].sort(), 'instâncias depois de desconectar');
  expectEqual(await stateOf(context, first), 'disconnected', 'estado depois de desconectar');
  // O encerramento pode gerar um aviso de conexão antes de a instância sumir; nenhum se perde.
  expect((await total(first)) >= start[0] + 4, 'avisos da conta desconectada não foram mantidos');

  // Redefinir a senha de uma conta em pareamento remove a instância dela.
  const reset = await api(context, 'PUT', '/api/accounts/password', {
    cookie: owner,
    body: { name: second.name, password: context.account('nova').password },
  });
  expect(reset.status === 204, `redefinição: ${reset.status} ${reset.body?.error?.code}`);
  expectEqual(await instanceNames(context), ['operator'], 'instâncias depois de redefinir');
  expectEqual(await links(context), 'operator|linked', 'vínculos depois de redefinir');

  await expectCheck(context, 'env');
  await expectCheck(context, 'secrets');
  await expectCheck(context, 'retention');
  await expectCleanLogs(context);
}
