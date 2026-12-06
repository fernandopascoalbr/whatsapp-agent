// Configuração e preparação que falham por causa permanente: item ausente, senha trocada sem o
// procedimento e armazenamento em versão mais nova (FR-020, FR-021, US2.5, US2.6).
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  createAdministrator,
  env,
  envCommand,
  expect,
  expectCleanLogs,
  expectEqual,
  logs,
  notices,
  query,
  repeat,
  sendConfirmed,
  snapshot,
} from './common.mjs';

const ITEM = 'APP_DB_PASSWORD';

async function refusedConfiguration(context) {
  const value = context.secrets[ITEM];
  for (const [name, given] of [
    ['vazio', ''],
    ['com o valor de exemplo', 'CHANGE_ME_app_db_password'],
  ]) {
    context.env[ITEM] = given;
    const result = await envCommand(context, 'up');
    expect(result.code !== 0 && result.output.includes(ITEM), `item ${name} não foi nomeado`);
    expect(!result.output.includes('CHANGE_ME_app'), 'o valor apareceu na recusa');
    context.env[ITEM] = value;
  }
  // Ausente: nem no shell nem no arquivo (o .env do repositório não é usado aqui).
  const file = join(context.folder, 'sem-item.env');
  writeFileSync(
    file,
    Object.entries(context.secrets)
      .filter(([item]) => item !== ITEM)
      .map(([item, secret]) => `${item}=${secret}\n`)
      .join(''),
    { mode: 0o600 },
  );
  const shell = { ...context.env };
  delete shell[ITEM];
  const preflight = await context.exec(process.execPath, ['infra/scripts/preflight.mjs', file], {
    env: shell,
  });
  expect(preflight.code !== 0 && preflight.stderr.includes(ITEM), 'item ausente não foi nomeado');
  const composed = await context.compose(['config', '--quiet'], {
    env: { ...shell, COMPOSE_ENV_FILES: file },
  });
  expect(composed.code !== 0 && composed.stderr.includes(ITEM), 'o compose aceitou o item ausente');
  rmSync(file);
  context.log('item ausente, vazio ou de exemplo é nomeado sem valor');
}

/** Subida que precisa falhar no backend, a tempo e sem alterar o armazenamento. */
async function expectFailedStart(context, cause, before) {
  const result = await envCommand(context, 'up');
  expect(result.code !== 0, `a subida teve sucesso: ${cause}`);
  expect(result.secondsAfterBuild <= 180, `a falha levou ${result.secondsAfterBuild} s após o build`);
  expect(/backend[^\n]*unhealthy/i.test(result.output), `${cause}: a falha não identifica o backend`);
  expect((await logs(context, 'backend')).includes(cause), `causa não registrada: ${cause}`);
  expectEqual(await snapshot(context), before, `armazenamento depois da falha (${cause})`);
  context.log(`${cause}: reprovado ${result.secondsAfterBuild.toFixed(1)} s após o build, nada alterado`);
}

export default async function scenario(context) {
  await refusedConfiguration(context);

  await env(context, 'up');
  await createAdministrator(context);
  await sendConfirmed(context, repeat(8));
  const counted = await notices(context);
  const before = await snapshot(context);
  const original = context.secrets[ITEM];

  context.setSecret(ITEM, `${original.slice(0, 24)}semprocedimento`);
  await expectFailedStart(context, 'storage pending (credentials refused)', before);
  await expectCleanLogs(context, original);

  context.setSecret(ITEM, original);
  await env(context, 'up');
  expectEqual(await notices(context), counted, 'dados com o valor restaurado');
  context.log('valor restaurado: saudável com os mesmos dados');

  await query(context, "INSERT INTO schema_migration (version, name) VALUES (99, 'futura')");
  const newer = await snapshot(context);
  await env(context, 'down');
  await expectFailedStart(context, 'storage pending (newer version)', newer);
  await expectCleanLogs(context);
  await query(context, 'DELETE FROM schema_migration WHERE version = 99');
  await env(context, 'up');
  expectEqual(await notices(context), counted, 'dados depois de removida a versão futura');
}
