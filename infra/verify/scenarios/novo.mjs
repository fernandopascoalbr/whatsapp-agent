// Ambiente a partir de nada: preparação sem passo manual, isolamento, concorrência, ciclos de parada,
// conferências e limpeza (US2.3, US2.4, US2.11, US2.12, US2.15, US2.16).
import {
  check,
  compose,
  env,
  expect,
  expectCheck,
  expectCleanLogs,
  expectEnvironments,
  expectEqual,
  expectIsolation,
  health,
  login,
  logs,
  notices,
  psql,
  query,
  repeat,
  sendConfirmed,
} from './common.mjs';

const CONNECT = `require('net').connect({ host: 'appdb', port: 5432 })
  .on('connect', () => process.exit(0)).on('error', () => process.exit(7));
setTimeout(() => process.exit(7), 3000);`;

async function expectReach(context) {
  const published = JSON.parse(
    `[${(await compose(context, 'ps', '--format', 'json', 'appdb')).trim().split('\n').join(',')}]`,
  )
    .flat()
    .flatMap((service) => service.Publishers ?? [])
    .filter((publisher) => publisher.PublishedPort > 0);
  expect(published.length === 0, 'o appdb tem porta publicada na máquina');
  for (const [service, command, reaches] of [
    ['backend', ['node', '-e', CONNECT], true],
    ['evolution', ['node', '-e', CONNECT], false],
    ['web', ['nc', '-z', '-w', '3', 'appdb', '5432'], false],
    ['postgres', ['nc', '-z', '-w', '3', 'appdb', '5432'], false],
  ]) {
    const result = await context.compose(['exec', '-T', service, ...command]);
    expect(
      (result.code === 0) === reaches,
      `${service} ${reaches ? 'não alcança' : 'alcança'} o appdb`,
    );
  }
}

async function expectRetentionRejects(context, place, value) {
  const result = await check(context, 'retention');
  expect(result.code !== 0, `check:retention aprovou o dado plantado em ${place}`);
  expect(result.stdout.includes(place), `check:retention não indicou ${place}`);
  expect(!result.stdout.includes(value), 'check:retention imprimiu o valor plantado');
}

async function plantedData(context) {
  const value = 'VALOR-PLANTADO-7431';
  await query(context, `CREATE TABLE sentinela (valor text); INSERT INTO sentinela VALUES ('${value}')`);
  await expectRetentionRejects(context, 'app.public.sentinela', value);
  await query(context, 'DROP TABLE sentinela');

  await query(
    context,
    `ALTER TABLE notice DROP CONSTRAINT notice_type_check;
     INSERT INTO notice VALUES ('${value}', 1, now())`,
  );
  await expectRetentionRejects(context, 'app.public.notice.type', value);
  await query(
    context,
    `DELETE FROM notice WHERE type = '${value}';
     ALTER TABLE notice ADD CONSTRAINT notice_type_check
       CHECK (type IN ('messages.upsert', 'connection.update', 'other'))`,
  );
  await expectCheck(context, 'retention');
  context.log('retenção: dado plantado reprova indicando o local; removido, aprova');
}

/** Um erro que citaria o valor não chega ao log do armazenamento. */
async function silentErrors(context) {
  const value = 'VALOR-DUPLICADO-9127';
  const target = {
    user: 'app_backend',
    database: 'app',
    host: 'appdb',
    password: context.secrets.APP_DB_PASSWORD,
  };
  const result = await psql(context, 'appdb', {
    ...target,
    sql: `CREATE TEMP TABLE duplicada (valor text PRIMARY KEY);
          INSERT INTO duplicada VALUES ('${value}'); INSERT INTO duplicada VALUES ('${value}')`,
  });
  expect(result.code !== 0 && /duplicate key/.test(result.stderr), 'o erro não foi provocado');
  expect(!(await logs(context, 'appdb')).includes(value), 'o log do appdb citou o valor');
}

export default async function scenario(context) {
  const first = await env(context, 'up');
  context.log(`subida de volume vazio: ${Math.round(first.seconds)} s`);
  for (const service of ['web', 'backend', 'evolution', 'postgres', 'appdb']) {
    const state = await context.compose(['ps', '--format', '{{.Health}}', service]);
    expect(state.stdout.trim() === 'healthy', `${service} não está saudável`);
  }
  expectEqual((await health(context)).storage, 'available', 'armazenamento na consulta pública');
  expectEqual(await notices(context), { total: 0, lastReceivedAt: null, types: {} }, 'vazio');

  await expectReach(context);
  await expectEnvironments(context);

  await sendConfirmed(context, repeat(100));
  const counted = await notices(context);
  expectEqual(counted.total, 100, '100 avisos simultâneos');
  expectEqual(
    Object.fromEntries(Object.entries(counted.types).map(([type, entry]) => [type, entry.count])),
    { 'messages.upsert': 34, 'connection.update': 33, other: 33 },
    'contagem por tipo',
  );
  context.log('100 avisos simultâneos somaram 100');

  await expectIsolation(context);

  for (let cycle = 1; cycle <= 10; cycle += 1) {
    await env(context, 'down');
    const up = await env(context, 'up');
    expectEqual(await notices(context), counted, `contagens após o ciclo ${cycle}`);
    context.log(`ciclo ${cycle} de parar e subir: preservado (subida em ${Math.round(up.seconds)} s)`);
  }

  await login(context);
  await expectCheck(context, 'env');
  await expectCheck(context, 'secrets');
  await expectCheck(context, 'retention');
  await plantedData(context);
  await silentErrors(context);
  await expectCleanLogs(context);

  await env(context, 'clean');
  await env(context, 'up');
  expectEqual((await notices(context)).total, 0, 'armazenamento vazio após a limpeza completa');
}
