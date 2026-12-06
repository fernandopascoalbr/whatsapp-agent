// pnpm test:storage: sobe um appdb descartável, roda a suíte do backend contra o PostgreSQL real e
// destrói tudo, também em falha. Dados e senha sintéticos.
import { randomBytes } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { freeBytes, MIN_FREE_BYTES, run } from './lib.mjs';

const PROJECT = 'whatsapp-agent-storage-test';
const COMPOSE = ['compose', '-p', PROJECT, '-f', 'infra/verify/compose.storage.yaml'];

async function main() {
  if (freeBytes() < MIN_FREE_BYTES) {
    console.error('test:storage: menos de 1,5 GB livres em disco; nada foi executado.');
    return 1;
  }
  const password = randomBytes(24).toString('hex');
  const env = { ...process.env, APP_DB_PASSWORD: password };
  const compose = (args, options) => run('docker', [...COMPOSE, ...args], { env, ...options });

  const cleanup = () => compose(['down', '--volumes', '--remove-orphans', '--rmi', 'local']);
  // Ctrl+C chega ao grupo inteiro: a limpeza abaixo ainda acontece.
  process.on('SIGINT', () => {});
  process.on('SIGTERM', () => {});

  try {
    const up = await compose(['up', '--build', '--detach', '--wait', '--wait-timeout', '120']);
    if (up.code !== 0) {
      console.error('test:storage: o appdb descartável não ficou saudável.');
      await compose(['logs', 'appdb']);
      return up.code;
    }
    const port = await compose(['port', 'appdb', '5432'], { capture: true });
    const published = /^127\.0\.0\.1:(\d+)$/.exec(port.stdout.trim())?.[1];
    if (port.code !== 0 || !published) {
      console.error('test:storage: a porta do appdb descartável não foi encontrada em loopback.');
      return 1;
    }
    const suite = await run('pnpm', ['--filter', '@whatsapp-agent/backend', 'run', 'test:storage'], {
      env: {
        ...process.env,
        TEST_STORAGE_HOST: '127.0.0.1',
        TEST_STORAGE_PORT: published,
        TEST_STORAGE_PASSWORD: password,
      },
    });
    return suite.code;
  } finally {
    await cleanup();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  process.exitCode = await main();
}
