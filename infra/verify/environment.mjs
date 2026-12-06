// pnpm test:environment [cenário...]: ambiente completo em projetos compose descartáveis
// (contracts/environment.md da feature 002). Somente dados e segredos sintéticos; nunca toca outros
// projetos nem o .env do repositório.
import { once } from 'node:events';
import { realpathSync } from 'node:fs';
import { createServer } from 'node:net';
import { pathToFileURL } from 'node:url';
import { createContext, freeBytes, MIN_FREE_BYTES, run } from './lib.mjs';

export const SCENARIOS = [
  'atualizacao',
  'atualizacao-002',
  'atualizacao-003',
  'atualizacao-004',
  'atualizacao-005',
  'novo',
  'indisponibilidade',
  'prazo',
  'credencial',
  'conexoes',
  'caixa-de-entrada',
  'agente',
];

/** Cenários pedidos; sem argumentos, todos. `undefined` quando há um desconhecido. */
export function select(argv) {
  const names = argv.filter((argument) => argument !== '--');
  if (names.some((name) => !SCENARIOS.includes(name))) return undefined;
  return names.length > 0 ? names : SCENARIOS;
}

/** Porta de loopback livre agora. */
async function freePort() {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  server.close();
  return port;
}

const load = async (name) => (await import(`./scenarios/${name}.mjs`)).default;

export async function runEnvironment(
  argv,
  { exec = run, free = freeBytes, log = console.log, load: scenarioFor = load } = {},
) {
  const names = select(argv);
  if (!names) {
    log(`uso: environment.mjs [${SCENARIOS.join('|')}]...`);
    return 2;
  }
  const results = [];
  for (const name of names) {
    if (free() < MIN_FREE_BYTES) {
      log('test:environment: menos de 1,5 GB livres em disco; cenário não executado.');
      results.push([name, false]);
      break;
    }
    const context = createContext(name, { port: await freePort(), exec, log });
    const started = Date.now();
    let passed = false;
    try {
      const scenario = await scenarioFor(name);
      context.log('início');
      await scenario(context);
      passed = true;
    } catch (error) {
      context.log(`FALHOU: ${error?.message ?? error}`);
    } finally {
      if (!(await context.cleanup())) {
        context.log('a limpeza do projeto falhou; confira o Docker');
        passed = false;
      }
      context.dispose();
    }
    context.log(`${passed ? 'ok' : 'reprovado'} em ${Math.round((Date.now() - started) / 1000)} s`);
    results.push([name, passed]);
  }
  for (const [name, passed] of results) {
    log(`test:environment: ${name}: ${passed ? 'ok' : 'reprovado'}`);
  }
  return results.every(([, passed]) => passed) ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  // Ctrl+C chega ao grupo inteiro: o comando em curso termina e a limpeza ainda acontece.
  process.on('SIGINT', () => {});
  process.on('SIGTERM', () => {});
  process.exitCode = await runEnvironment(process.argv.slice(2));
}
