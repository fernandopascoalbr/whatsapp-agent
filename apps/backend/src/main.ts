import { createApp } from './app.js';
import { PurgeService } from './features/accounts/index.js';
import { ConfigError } from './shared/config.js';
import { log, logConfigError } from './shared/log.js';
import { STORAGE, type Storage } from './storage/index.js';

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
  // Depois de escutar e sem esperar: o backend responde mesmo sem armazenamento (FR-026).
  const storage = app.get<Storage>(STORAGE);
  storage.start();
  const purge = app.get(PurgeService);
  purge.start();
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, () => {
      log('stopping');
      purge.stop();
      app
        .close()
        .then(() => storage.stop())
        .then(() => process.exit(0), fail);
    });
  }
} catch (error) {
  if (error instanceof ConfigError) logConfigError(error);
  else log('startFailed');
  process.exit(1);
}
