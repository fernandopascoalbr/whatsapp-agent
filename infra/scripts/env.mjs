// Comandos do ambiente (contracts/environment.md). Usa somente Node e Docker.
import { spawn } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runPreflight } from './preflight.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

/**
 * A construção é um comando separado para o prazo de espera contar somente da subida: um
 * armazenamento que não fica pronto reprova em menos de 3 minutos depois das imagens (FR-026).
 */
const UP = [
  { args: ['build'], done: 'env: imagens construídas' },
  { args: ['up', '--detach', '--wait', '--wait-timeout', '175'] },
];

const COMMANDS = {
  up: { steps: UP, preflight: true, reports: true },
  dev: {
    steps: [{ args: ['-f', 'compose.yaml', '-f', 'compose.dev.yaml', 'up', '--build', '--watch'] }],
    preflight: true,
  },
  // Troca da senha do armazenamento: o appdb é recriado com o valor novo, que é aplicado por dentro.
  rotate: {
    steps: [
      { args: ['up', '--build', '--detach', '--wait', 'appdb'] },
      { args: ['exec', '-T', 'appdb', '/appdb/rotate.sh'] },
      ...UP,
    ],
    preflight: true,
    reports: true,
  },
  ps: { steps: [{ args: ['ps', '--all'] }] },
  logs: { steps: [{ args: ['logs'] }], forwards: true },
  down: { steps: [{ args: ['down'] }] },
  clean: { steps: [{ args: ['down', '--volumes', '--remove-orphans'] }] },
};

function docker(args) {
  return new Promise((resolve) => {
    const child = spawn('docker', args, { cwd: ROOT, stdio: 'inherit' });
    // Ctrl+C chega ao grupo inteiro: aguarda o Docker encerrar antes de sair.
    const ignore = () => {};
    process.on('SIGINT', ignore);
    const forward = () => child.kill('SIGTERM');
    process.on('SIGTERM', forward);
    const finish = (code) => {
      process.off('SIGINT', ignore);
      process.off('SIGTERM', forward);
      resolve(code);
    };
    child.on('error', () => {
      console.error('env: não foi possível executar o Docker.');
      finish(127);
    });
    child.on('close', (code) => finish(code ?? 1));
  });
}

export async function runEnv(
  argv,
  { exec = docker, preflight = runPreflight, log = console.error } = {},
) {
  const [name, ...rest] = argv;
  const command = Object.hasOwn(COMMANDS, name ?? '') ? COMMANDS[name] : undefined;
  if (!command) {
    log('uso: env.mjs up|dev|rotate|ps|logs|down|clean [serviço]');
    return 2;
  }
  if (command.preflight && !preflight()) return 1;
  const extra = command.forwards ? rest.filter((argument) => argument !== '--') : [];
  for (const step of command.steps) {
    const code = await exec(['compose', ...step.args, ...extra]);
    if (code !== 0) {
      if (command.reports) {
        log('env: a subida falhou. Estado de cada parte:');
        await exec(['compose', 'ps', '--all']);
        log('env: veja os detalhes com pnpm env:logs <parte>.');
      }
      return code;
    }
    if (step.done) log(step.done);
  }
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  process.exitCode = await runEnv(process.argv.slice(2));
}
