// Procura os segredos do .env nos logs e no conteúdo servido pela web, e arquivos .env* nas
// imagens próprias. Informa somente nome e local: valores nunca são impressos.
import { execFile } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { loadValues, OPTIONAL_SECRETS, SECRETS } from './preflight.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SERVICES = ['web', 'backend', 'evolution', 'postgres', 'appdb'];
const BUILT = '/usr/share/nginx/html';
const DEV = '/app/apps/web';
const QR_TRACE = 'data:image/png;base64';

async function compose(args) {
  const { stdout } = await promisify(execFile)('docker', args, {
    cwd: ROOT,
    encoding: 'buffer',
    maxBuffer: 256 * 1024 * 1024,
  });
  return stdout;
}

export async function runCheckSecrets({
  exec = compose,
  values = loadValues(`${ROOT}.env`, process.env).values,
  log = console.log,
} = {}) {
  const missing = SECRETS.filter((name) => !values[name]);
  if (missing.length > 0) {
    log(`check:secrets: sem valor para procurar: ${missing.join(', ')}`);
    return 1;
  }
  const found = [];
  // Os opcionais só são procurados quando definidos.
  const searched = [...SECRETS, ...OPTIONAL_SECRETS.filter((name) => values[name])];
  const search = (content, location) => {
    for (const name of searched) {
      if (content.includes(values[name])) found.push(`${name} em ${location}`);
    }
  };
  const run = (...args) => exec(['compose', ...args]);
  const lines = async (...args) => String(await run(...args)).split('\n').filter(Boolean);

  try {
    for (const service of SERVICES) {
      const output = await run('logs', '--no-color', '--no-log-prefix', service);
      search(output, `logs de ${service}`);
      if (output.includes(QR_TRACE)) found.push(`imagem de QR em logs de ${service}`);
    }

    // Execução construída serve arquivos estáticos; no desenvolvimento o Vite serve o código.
    const built = await run('exec', '-T', 'web', 'test', '-d', BUILT).then(
      () => true,
      () => false,
    );
    const served = built ? BUILT : DEV;
    const filter = built ? [] : ['-not', '-path', '*/node_modules/*'];
    for (const file of await lines('exec', '-T', 'web', 'find', served, '-type', 'f', ...filter)) {
      search(await run('exec', '-T', 'web', 'cat', file), `web:${file}`);
    }

    for (const [service, folder] of [
      ['backend', '/app'],
      ['web', served],
    ]) {
      for (const file of await lines('exec', '-T', service, 'find', folder, '-name', '.env*')) {
        found.push(`arquivo de ambiente em ${service}:${file}`);
      }
    }
  } catch {
    // O erro do Docker poderia citar o conteúdo lido.
    log('check:secrets: não foi possível verificar; o ambiente está no ar?');
    return 1;
  }

  log(`check:secrets: ${found.length} ocorrência(s)`);
  for (const occurrence of found) log(`  - ${occurrence}`);
  return found.length === 0 ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  process.exitCode = await runCheckSecrets();
}
