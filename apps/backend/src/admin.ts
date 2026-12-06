// Entrada dos comandos do administrador, executada dentro do contêiner do backend por
// `pnpm admin:create` e `pnpm admin:recover` (contracts/cli.md).
import 'reflect-metadata';
import { createTerminal, runAdminCommand } from './features/accounts/index.js';
import { loadConfig } from './shared/config.js';
import { PostgresStorage } from './storage/index.js';

const terminal = createTerminal(process.stdin, process.stdout);

// A saída padrão do Node para falhas não tratadas imprime a exceção, que pode citar dados.
function fail(): never {
  process.stdin.setRawMode?.(false);
  terminal.print('falha inesperada; não foi possível confirmar a operação');
  process.exit(1);
}
process.on('uncaughtException', fail);
process.on('unhandledRejection', fail);

const [action, ...extra] = process.argv.slice(2);

if ((action !== 'create' && action !== 'recover') || extra.length > 0) {
  terminal.print('uso: node dist/admin.js create|recover');
  process.exitCode = 2;
} else {
  try {
    const config = loadConfig();
    const storage = new PostgresStorage(config);
    process.exitCode = await runAdminCommand(action, {
      storage,
      terminal,
      secret: config.appDbPassword,
    });
    await storage.stop();
  } catch {
    fail();
  }
}
terminal.close();
