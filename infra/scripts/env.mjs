// Comandos do ambiente (contracts/environment.md). Usa somente Node e Docker.
import { spawn } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runPreflight } from './preflight.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

const COMMANDS = {
  up: { args: ['up', '--build', '--detach', '--wait'], preflight: true },
  dev: {
    args: ['-f', 'compose.yaml', '-f', 'compose.dev.yaml', 'up', '--build', '--watch'],
    preflight: true,
  },
  ps: { args: ['ps', '--all'] },
  logs: { args: ['logs'], forwards: true },
  down: { args: ['down'] },
  clean: { args: ['down', '--volumes', '--remove-orphans'] },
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
    log('uso: env.mjs up|dev|ps|logs|down|clean [serviço]');
    return 2;
  }
  if (command.preflight && !preflight()) return 1;
  const extra = command.forwards ? rest.filter((argument) => argument !== '--') : [];
  const code = await exec(['compose', ...command.args, ...extra]);
  if (name === 'up' && code !== 0) {
    log('env: a subida falhou. Estado de cada parte:');
    await exec(['compose', ...COMMANDS.ps.args]);
    log('env: veja os detalhes com pnpm env:logs <parte>.');
  }
  return code;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  process.exitCode = await runEnv(process.argv.slice(2));
}
