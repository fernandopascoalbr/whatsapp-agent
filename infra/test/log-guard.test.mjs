import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

import { startGuard } from '../evolution/log-guard.mjs';

const guardPath = fileURLToPath(new URL('../evolution/log-guard.mjs', import.meta.url));

const VOCABULARY =
  /^evolution-guard: (started|migrations applied|migrations failed|client generated|listening|error reported \(count=\d+\)|suppressed lines=\d+|exited code=\d+ signal=(none|SIG[A-Z0-9]+))$/;

const SENTINELS = ['SENTINELA', '00000000000', '5511900000000', '█', '▀', 'xxxxxxxx'];

// Filho sintético: imita o que a Evolution imprime, sem nenhum dado real.
const CHILD = `
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const [mode, markerFile] = process.argv.slice(2);
const out = (text) => process.stdout.write(text + '\\n');
const err = (text) => process.stderr.write(text + '\\n');

if (mode === 'noise') {
  out('{');
  out("  key: { remoteJid: '00000000000@s.whatsapp.net' },");
  out("  pushName: 'SENTINELA-NOME',");
  out("  message: { conversation: 'SENTINELA-CONTEUDO' }");
  out('}');
  out('█▀▀▀▀▀█ ▄▀ █▀▀▀▀▀█ SENTINELA-QR');
  out('5511900000000');
  out('evolution-guard: started SENTINELA-FALSA');
  out('evolution-guard: exited code=0 signal=none');
  out('Migration succeeded SENTINELA-MIGRACAO');
  out('Migration succeeded SENTINELA-REPETIDA');
  out('Prisma generate succeeded 00000000000');
  out('Prisma generate succeeded SENTINELA-REPETIDA');
  err('[Evolution API] ERROR SENTINELA-ERRO-1');
  err('[Evolution API] ERROR SENTINELA-ERRO-2');
  err('Migration failed SENTINELA-FALHA');
  err('evolution-guard: error reported (count=999) SENTINELA ERROR');
  process.stdout.write('x'.repeat(5 * 1024 * 1024) + 'SENTINELA-SEM-QUEBRA');
  process.exitCode = 7;
} else if (mode === 'wait') {
  if (markerFile.endsWith('-parent')) {
    const grandchildMarker = markerFile.replace(/-parent$/, '-grandchild');
    spawn(process.execPath, [process.argv[1], 'wait', grandchildMarker], {
      stdio: ['ignore', 'inherit', 'inherit'],
    });
  }
  const timer = setInterval(() => {}, 1000);
  for (const signal of ['SIGTERM', 'SIGINT']) {
    process.on(signal, () => {
      writeFileSync(markerFile, signal);
      out('SENTINELA-ENCERRANDO');
      process.exitCode = 3;
      clearInterval(timer);
    });
  }
  if (markerFile.endsWith('-grandchild')) out('Prisma generate succeeded SENTINELA');
} else if (mode === 'killed') {
  out('SENTINELA-ANTES');
  setTimeout(() => process.kill(process.pid, 'SIGKILL'), 100);
  setInterval(() => {}, 1000);
} else if (mode === 'errors') {
  for (let i = 0; i < 20; i += 1) err('ERROR SENTINELA ' + i);
  setTimeout(() => {
    for (let i = 0; i < 5; i += 1) err('ERROR SENTINELA tarde ' + i);
  }, 400);
  setTimeout(() => {}, 900);
} else if (mode === 'split') {
  // Marcador partido entre duas escritas.
  process.stdout.write('SENTINELA Migration succ');
  setTimeout(() => process.stdout.write('eeded SENTINELA\\n'), 100);
}
`;

let folder;
let childPath;

before(() => {
  folder = mkdtempSync(join(tmpdir(), 'log-guard-'));
  childPath = join(folder, 'child.mjs');
  writeFileSync(childPath, CHILD);
});

after(() => rmSync(folder, { recursive: true, force: true }));

function runCli(args) {
  const guard = spawn(process.execPath, [guardPath, process.execPath, childPath, ...args], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const result = { stdout: '', stderr: '', guard };
  guard.stdout.on('data', (chunk) => (result.stdout += chunk));
  guard.stderr.on('data', (chunk) => (result.stderr += chunk));
  result.done = once(guard, 'close').then(([code]) => ({ ...result, code }));
  return result;
}

const lines = (text) => text.split('\n').filter(Boolean);

function assertClosedVocabulary(output) {
  for (const line of lines(output)) assert.match(line, VOCABULARY);
  for (const sentinel of SENTINELS) assert.ok(!output.includes(sentinel), `vazou: ${sentinel}`);
}

const sum = (output, pattern) =>
  lines(output).reduce((total, line) => total + Number(pattern.exec(line)?.[1] ?? 0), 0);

async function waitFor(condition, timeoutMs = 5000) {
  const limit = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > limit) throw new Error('condição não atingida a tempo');
    await delay(20);
  }
}

describe('log-guard', () => {
  it('só emite o vocabulário fechado, com contadores corretos e o código do filho', async () => {
    const { stdout, stderr, code } = await runCli(['noise']).done;

    assert.equal(stderr, '');
    assertClosedVocabulary(stdout);
    const output = lines(stdout);
    assert.equal(output[0], 'evolution-guard: started');
    assert.equal(output.filter((l) => l.endsWith('migrations applied')).length, 1);
    assert.equal(output.filter((l) => l.endsWith('client generated')).length, 1);
    assert.equal(output.filter((l) => l.endsWith('migrations failed')).length, 1);
    // 3 linhas com ERROR em stderr.
    assert.equal(sum(stdout, /error reported \(count=(\d+)\)/), 3);
    // 13 linhas completas em stdout, 4 em stderr e 1 sem quebra, menos as 3 que viraram marcos.
    assert.equal(sum(stdout, /suppressed lines=(\d+)/), 15);
    assert.equal(output.at(-1), 'evolution-guard: exited code=7 signal=none');
    assert.equal(code, 7);
  });

  it('reconhece marcador partido entre duas escritas', async () => {
    const { stdout, code } = await runCli(['split']).done;
    assertClosedVocabulary(stdout);
    assert.ok(lines(stdout).includes('evolution-guard: migrations applied'));
    assert.equal(code, 0);
  });

  for (const signal of ['SIGTERM', 'SIGINT']) {
    it(`repassa o encerramento (${signal}) a todo o grupo de processos do filho`, async () => {
      const parentMarker = join(folder, `${signal}-parent`);
      const grandchildMarker = join(folder, `${signal}-grandchild`);
      const run = runCli(['wait', parentMarker]);
      // A linha "client generated" só sai depois que o neto está pronto.
      await waitFor(() => run.stdout.includes('client generated'));
      run.guard.kill(signal);
      const { stdout, code } = await run.done;

      assertClosedVocabulary(stdout);
      assert.equal(readFileSync(parentMarker, 'utf8'), signal);
      assert.equal(readFileSync(grandchildMarker, 'utf8'), signal);
      assert.equal(code, 3);
      assert.equal(lines(stdout).at(-1), 'evolution-guard: exited code=3 signal=none');
    });
  }

  it('informa o sinal quando o filho é morto', async () => {
    const { stdout, code } = await runCli(['killed']).done;
    assertClosedVocabulary(stdout);
    assert.equal(lines(stdout).at(-1), 'evolution-guard: exited code=137 signal=SIGKILL');
    assert.equal(code, 137);
  });

  it('encerra com falha quando o comando não existe, sem repetir o nome', async () => {
    const guard = spawn(process.execPath, [guardPath, join(folder, 'SENTINELA-inexistente')]);
    let output = '';
    guard.stdout.on('data', (chunk) => (output += chunk));
    guard.stderr.on('data', (chunk) => (output += chunk));
    const [code] = await once(guard, 'close');
    assertClosedVocabulary(output);
    assert.equal(code, 127);
  });

  it('limita a frequência dos avisos de erro sem perder a contagem', async () => {
    const written = [];
    const times = [];
    const run = startGuard({
      command: process.execPath,
      args: [childPath, 'errors'],
      errorIntervalMs: 150,
      suppressedIntervalMs: 150,
      port: null,
      write: (line) => {
        written.push(line);
        if (line.includes('error reported')) times.push(Date.now());
      },
    });
    assert.equal(await run.exited, 0);

    const output = written.join('');
    assertClosedVocabulary(output);
    assert.equal(sum(output, /error reported \(count=(\d+)\)/), 25);
    assert.equal(sum(output, /suppressed lines=(\d+)/), 25);
    assert.equal(times.length, 2);
    assert.ok(times[1] - times[0] >= 140);
  });

  it('avisa uma única vez quando a porta passa a aceitar conexão', async () => {
    const server = createServer((socket) => socket.end());
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const written = [];
    const run = startGuard({
      command: process.execPath,
      args: [childPath, 'errors'],
      port: server.address().port,
      portPollMs: 50,
      write: (line) => written.push(line),
    });
    await run.exited;
    server.close();
    assert.equal(written.filter((l) => l === 'evolution-guard: listening\n').length, 1);
  });
});
