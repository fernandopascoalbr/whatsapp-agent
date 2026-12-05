import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { runEnv } from '../scripts/env.mjs';

const scripts = fileURLToPath(new URL('../scripts/', import.meta.url));

function harness({ preflightOk = true, codes = [] } = {}) {
  const calls = [];
  const events = [];
  return {
    calls,
    events,
    options: {
      exec: async (args) => {
        calls.push(args.join(' '));
        events.push('docker');
        return codes[calls.length - 1] ?? 0;
      },
      preflight: () => {
        events.push('preflight');
        return preflightOk;
      },
      log: () => {},
    },
  };
}

const DEV = 'compose -f compose.yaml -f compose.dev.yaml up --build --watch';
const BUILD = 'compose build';
const UP = 'compose up --detach --wait --wait-timeout 175';
const ROTATE = [
  'compose up --build --detach --wait appdb',
  'compose exec -T appdb /appdb/rotate.sh',
  BUILD,
  UP,
];
const STATE = 'compose ps --all';
const BUILT = 'env: imagens construídas';

describe('env.mjs', () => {
  for (const [argv, expected] of [
    [['dev'], DEV],
    [['ps'], 'compose ps --all'],
    [['logs'], 'compose logs'],
    [['logs', 'evolution'], 'compose logs evolution'],
    [['logs', '--', 'backend'], 'compose logs backend'],
    [['down'], 'compose down'],
    [['clean'], 'compose down --volumes --remove-orphans'],
  ]) {
    it(`${argv.join(' ')} → docker ${expected}`, async () => {
      const { calls, options } = harness();
      assert.equal(await runEnv(argv, options), 0);
      assert.deepEqual(calls, [expected]);
    });
  }

  it('up: constrói, avisa e só então sobe, com o prazo de espera de FR-026', async () => {
    const { calls, options } = harness();
    const order = [];
    const exec = async (args) => {
      order.push(args.join(' '));
      return options.exec(args);
    };
    assert.equal(await runEnv(['up'], { ...options, exec, log: (line) => order.push(line) }), 0);
    assert.deepEqual(calls, [BUILD, UP]);
    assert.deepEqual(order, [BUILD, BUILT, UP]);
  });

  it('up: falha na construção para ali, sem subir nem anunciar imagens', async () => {
    const { calls, options } = harness({ codes: [9] });
    const lines = [];
    assert.equal(await runEnv(['up'], { ...options, log: (line) => lines.push(line) }), 9);
    assert.deepEqual(calls, [BUILD, STATE]);
    assert.ok(!lines.includes(BUILT));
  });

  it('rotate: aplica a senha nova no appdb e depois sobe o ambiente', async () => {
    const { calls, events, options } = harness();
    assert.equal(await runEnv(['rotate'], options), 0);
    assert.deepEqual(calls, ROTATE);
    assert.equal(events[0], 'preflight');
  });

  for (const [index, code] of [0, 1, 2, 3].entries()) {
    it(`rotate: para na primeira falha (passo ${code + 1})`, async () => {
      const codes = [0, 0, 0, 0];
      codes[index] = 5;
      const { calls, options } = harness({ codes });
      assert.equal(await runEnv(['rotate'], options), 5);
      assert.deepEqual(calls, [...ROTATE.slice(0, index + 1), STATE]);
    });
  }

  for (const [command, dockerCalls] of [
    ['up', 2],
    ['dev', 1],
    ['rotate', 4],
  ]) {
    it(`${command}: preflight antes do Docker`, async () => {
      const { events, options } = harness();
      await runEnv([command], options);
      assert.deepEqual(events, ['preflight', ...Array(dockerCalls).fill('docker')]);
    });

    it(`${command}: não chama o Docker se o preflight falhar`, async () => {
      const { calls, options } = harness({ preflightOk: false });
      assert.equal(await runEnv([command], options), 1);
      assert.deepEqual(calls, []);
    });
  }

  for (const command of ['ps', 'logs', 'down', 'clean']) {
    it(`${command}: não depende do preflight`, async () => {
      const { events, options } = harness({ preflightOk: false });
      assert.equal(await runEnv([command], options), 0);
      assert.deepEqual(events, ['docker']);
    });
  }

  it('falha do up propaga o código e mostra o estado de cada parte', async () => {
    const { calls, options } = harness({ codes: [0, 17, 0] });
    assert.equal(await runEnv(['up'], options), 17);
    assert.deepEqual(calls, [BUILD, UP, STATE]);
  });

  it('comando desconhecido não chama o Docker', async () => {
    const { calls, options } = harness();
    assert.equal(await runEnv(['apagar'], options), 2);
    assert.equal(await runEnv([], options), 2);
    assert.deepEqual(calls, []);
  });

  it('funciona sem node_modules: os scripts só importam o Node e uns aos outros', () => {
    for (const file of readdirSync(scripts)) {
      const source = readFileSync(`${scripts}${file}`, 'utf8');
      for (const [, specifier] of source.matchAll(/\bfrom\s+'([^']+)'/g)) {
        assert.match(specifier, /^(node:|\.\/)/, `${file}: ${specifier}`);
      }
    }
  });

  it('executado direto sem argumentos, mostra o uso', () => {
    const result = spawnSync(process.execPath, [`${scripts}env.mjs`], { encoding: 'utf8' });
    assert.equal(result.status, 2);
    assert.match(result.stderr, /up\|dev\|rotate\|ps\|logs\|down\|clean/);
  });
});
