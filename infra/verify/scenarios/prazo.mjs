// Prazos de subida, cronometrados desde o fim da construção (FR-026, US2.10, SC-007): armazenamento
// atrasado em 150 s ainda leva ao sucesso; o que nunca fica pronto reprova em até 180 s.
import {
  compose,
  createAdministrator,
  env,
  envCommand,
  expect,
  expectEqual,
  notices,
  repeat,
  sendConfirmed,
} from './common.mjs';

const OVERRIDE = 'compose.yaml:infra/verify/compose.delay.yaml';

function delayed(context, seconds) {
  context.env.COMPOSE_FILE = OVERRIDE;
  context.env.APPDB_DELAY_SECONDS = String(seconds);
  return envCommand(context, 'up');
}

function restore(context) {
  delete context.env.COMPOSE_FILE;
  delete context.env.APPDB_DELAY_SECONDS;
}

export default async function scenario(context) {
  await env(context, 'up');
  await createAdministrator(context);
  await sendConfirmed(context, repeat(4));
  const before = await notices(context);
  await env(context, 'down');

  const never = await delayed(context, 100_000);
  expect(never.code !== 0, 'a subida teve sucesso sem armazenamento');
  expect(never.secondsAfterBuild <= 180, `a falha levou ${never.secondsAfterBuild} s após o build`);
  expect(/(backend|appdb)[^\n]*unhealthy/i.test(never.output), 'a falha não nomeia a parte não saudável');
  for (const value of Object.values(context.env).filter((item) => item.length === 48)) {
    expect(!never.output.includes(value), 'a saída exibiu um segredo');
  }
  context.log(`nunca disponível: reprovado ${never.secondsAfterBuild.toFixed(1)} s após o build`);
  restore(context);
  await compose(context, 'down');

  const late = await delayed(context, 150);
  expect(
    late.code === 0,
    `atraso de 150 s reprovou após ${late.secondsAfterBuild} s:\n${late.output.split('\n').slice(-30).join('\n')}`,
  );
  expect(late.secondsAfterBuild >= 150, 'o atraso não foi aplicado');
  context.log(`atraso de 150 s: saudável ${late.secondsAfterBuild.toFixed(1)} s após o build`);
  expectEqual(await notices(context), before, 'dados preservados pelas duas subidas');
  restore(context);
}
