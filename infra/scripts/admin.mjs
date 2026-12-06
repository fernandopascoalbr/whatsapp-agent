// pnpm admin:create e pnpm admin:recover (contracts/cli.md): executa o comando dentro do contêiner
// do backend, com a entrada e a saída deste terminal. Nenhum dado passa por argumento.
import { spawn } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const ACTIONS = ['create', 'recover'];

function docker(args, stdio) {
  return new Promise((resolve) => {
    const child = spawn('docker', args, { cwd: ROOT, stdio });
    const out = [];
    child.stdout?.on('data', (chunk) => out.push(chunk));
    // Ctrl+C chega ao grupo inteiro: aguarda o Docker encerrar antes de sair.
    const ignore = () => {};
    process.on('SIGINT', ignore);
    const finish = (code) => {
      process.off('SIGINT', ignore);
      resolve({ code, stdout: Buffer.concat(out).toString() });
    };
    child.on('error', () => finish(127));
    child.on('close', (code) => finish(code ?? 1));
  });
}

export async function runAdmin(
  argv,
  {
    query = (args) => docker(args, ['ignore', 'pipe', 'ignore']),
    exec = async (args) => (await docker(args, 'inherit')).code,
    interactive = process.stdin.isTTY === true,
    log = console.error,
  } = {},
) {
  const [action, ...extra] = argv;
  // A mensagem não repete o que foi digitado: poderia ser uma senha.
  if (!ACTIONS.includes(action) || extra.length > 0) {
    log('uso: pnpm admin:create | pnpm admin:recover (sem argumentos)');
    return 2;
  }
  const state = await query(['compose', 'ps', '--status', 'running', '--quiet', 'backend']);
  if (state.code !== 0 || state.stdout.trim() === '') {
    log('admin: o ambiente não está no ar; execute pnpm env:up');
    return 1;
  }
  const terminal = interactive ? [] : ['-T'];
  return exec(['compose', 'exec', ...terminal, 'backend', 'node', 'dist/admin.js', action]);
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  process.exitCode = await runAdmin(process.argv.slice(2));
}
