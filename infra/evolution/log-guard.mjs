// Filtro de saída da Evolution (contracts/log-guard.md). Falha fechada: nenhum byte vindo do
// processo filho é repassado; a saída contém somente as linhas constantes deste arquivo, e os
// únicos valores variáveis são números do próprio filtro ou do sistema operacional.
import { spawn } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { connect } from 'node:net';
import { constants } from 'node:os';
import { pathToFileURL } from 'node:url';

const ORIGINAL_COMMAND = {
  command: '/bin/bash',
  args: ['-c', '. ./Docker/scripts/deploy_database.sh && npm run start:prod'],
  cwd: '/evolution',
};

const MARKERS = {
  applied: 'Migration succeeded',
  migrationFailed: 'Migration failed',
  generateFailed: 'Prisma generate failed',
  generated: 'Prisma generate succeeded',
  error: 'ERROR',
};

// Basta guardar o fim do trecho anterior para achar um marcador partido entre duas leituras.
const CARRY = Math.max(...Object.values(MARKERS).map((marker) => marker.length)) - 1;

/** Examina um fluxo linha a linha sem reter o conteúdo: a memória não cresce com a linha. */
function lineScanner(onLine) {
  let carry = '';
  let found = new Set();
  let pending = false;

  const scan = (segment) => {
    if (segment === '') return;
    pending = true;
    const text = carry + segment;
    for (const [name, marker] of Object.entries(MARKERS)) {
      if (text.includes(marker)) found.add(name);
    }
    carry = text.slice(-CARRY);
  };
  const finishLine = () => {
    onLine(found);
    carry = '';
    found = new Set();
    pending = false;
  };

  return {
    push(chunk) {
      const text = chunk.toString('latin1');
      let start = 0;
      for (let end = text.indexOf('\n'); end !== -1; end = text.indexOf('\n', start)) {
        scan(text.slice(start, end));
        finishLine();
        start = end + 1;
      }
      scan(text.slice(start));
    },
    end() {
      if (pending) finishLine();
    },
  };
}

export function startGuard({
  command,
  args = [],
  cwd,
  write,
  port = 8080,
  portPollMs = 1000,
  errorIntervalMs = 10_000,
  suppressedIntervalMs = 60_000,
  lingerMs = 5000,
}) {
  const emit = (message) => write(`evolution-guard: ${message}\n`);
  let errors = 0;
  let suppressed = 0;
  let lastErrorReport = -Infinity;
  const once = new Set();

  const reportErrors = () => {
    if (errors === 0) return;
    emit(`error reported (count=${errors})`);
    errors = 0;
    lastErrorReport = Date.now();
  };
  const reportSuppressed = () => {
    if (suppressed === 0) return;
    emit(`suppressed lines=${suppressed}`);
    suppressed = 0;
  };
  const emitOnce = (message) => {
    if (once.has(message)) return false;
    once.add(message);
    emit(message);
    return true;
  };

  const onLine = (found) => {
    if (found.has('error')) errors += 1;
    let milestone = false;
    if (found.has('applied')) milestone = emitOnce('migrations applied') || milestone;
    if (found.has('generated')) milestone = emitOnce('client generated') || milestone;
    if (found.has('migrationFailed') || found.has('generateFailed')) {
      emit('migrations failed');
      milestone = true;
    }
    if (!milestone) suppressed += 1;
  };

  // `detached` cria um grupo de processos, para o encerramento alcançar também os netos.
  const child = spawn(command, args, { cwd, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  const signalGroup = (signal) => {
    if (child.pid === undefined) return;
    try {
      process.kill(-child.pid, signal);
    } catch {
      // O grupo já terminou.
    }
  };

  const scanners = [child.stdout, child.stderr].map((stream) => {
    const scanner = lineScanner(onLine);
    stream.on('data', (chunk) => scanner.push(chunk));
    return scanner;
  });

  const timers = [
    setInterval(reportErrors, errorIntervalMs),
    setInterval(reportSuppressed, suppressedIntervalMs),
  ];

  let probe;
  if (port !== null) {
    const poll = setInterval(() => {
      probe?.destroy();
      probe = connect({ host: '127.0.0.1', port });
      probe.on('error', () => {});
      probe.on('connect', () => {
        probe.destroy();
        clearInterval(poll);
        emitOnce('listening');
      });
    }, portPollMs);
    timers.push(poll);
  }

  const exited = new Promise((resolve) => {
    let failedToStart = false;
    let linger;
    child.on('spawn', () => emit('started'));
    // A mensagem do erro citaria o comando; só o código sai.
    child.on('error', () => {
      failedToStart = child.pid === undefined;
    });
    // Netos que sobrevivam ao filho segurariam os pipes e impediriam o reinício do contêiner.
    child.on('exit', () => {
      linger = setTimeout(() => signalGroup('SIGKILL'), lingerMs);
    });
    child.on('close', (code, signal) => {
      clearTimeout(linger);
      timers.forEach(clearInterval);
      probe?.destroy();
      scanners.forEach((scanner) => scanner.end());
      if (Date.now() - lastErrorReport >= errorIntervalMs) reportErrors();
      reportSuppressed();
      const status = failedToStart ? 127 : (code ?? 128 + (constants.signals[signal] ?? 0));
      emit(`exited code=${status} signal=${signal ?? 'none'}`);
      resolve(status);
    });
  });

  return { exited, signal: signalGroup };
}

function main(argv) {
  let guard;
  // Qualquer falha do próprio filtro derruba o contêiner sem imprimir pilha, que poderia citar
  // trechos da saída do filho. Nunca há caminho de saída sem filtro.
  const abort = () => {
    guard?.signal('SIGKILL');
    process.exit(70);
  };
  process.on('uncaughtException', abort);
  process.on('unhandledRejection', abort);
  process.stdout.on('error', abort);

  const target = argv.length > 0 ? { command: argv[0], args: argv.slice(1) } : ORIGINAL_COMMAND;
  guard = startGuard({ ...target, write: (line) => process.stdout.write(line) });
  for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => guard.signal(signal));
  guard.exited.then((status) => {
    process.exitCode = status;
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  main(process.argv.slice(2));
}
