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

describe('env.mjs', () => {
  for (const [argv, expected] of [
    [['up'], 'compose up --build --detach --wait'],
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

  for (const command of ['up', 'dev']) {
    it(`${command}: preflight antes do Docker`, async () => {
      const { events, options } = harness();
      await runEnv([command], options);
      assert.deepEqual(events, ['preflight', 'docker']);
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
    const { calls, options } = harness({ codes: [17, 0] });
    assert.equal(await runEnv(['up'], options), 17);
    assert.deepEqual(calls, ['compose up --build --detach --wait', 'compose ps --all']);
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
    assert.match(result.stderr, /up\|dev\|ps\|logs\|down\|clean/);
  });
});
