import { createApp } from './app.js';
import { ConfigError } from './shared/config.js';
import { log, logConfigError } from './shared/log.js';

// A saída padrão do Node para falhas não tratadas imprime a exceção, que pode citar dados.
function fail(): never {
  log('unexpectedError');
  process.exit(1);
}
process.on('uncaughtException', fail);
process.on('unhandledRejection', fail);

try {
  const app = await createApp();
  await app.listen(3000);
  log('started');
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, () => {
      log('stopping');
      app.close().then(() => process.exit(0), fail);
    });
  }
} catch (error) {
  if (error instanceof ConfigError) logConfigError(error);
  else log('startFailed');
  process.exit(1);
}
