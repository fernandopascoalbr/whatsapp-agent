import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { runAdmin } from '../scripts/admin.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const STATE = 'compose ps --status running --quiet backend';
const STOPPED = 'admin: o ambiente não está no ar; execute pnpm env:up';
const USAGE = 'uso: pnpm admin:create | pnpm admin:recover (sem argumentos)';

function harness({ running = 'abc123\n', stateCode = 0, code = 0, interactive = true } = {}) {
  const calls = [];
  const messages = [];
  return {
    calls,
    messages,
    options: {
      query: async (args) => {
        calls.push(args.join(' '));
        return { code: stateCode, stdout: running };
      },
      exec: async (args) => {
        calls.push(args.join(' '));
        return code;
      },
      interactive,
      log: (message) => messages.push(message),
    },
  };
}

describe('admin.mjs (contracts/cli.md, "Script na máquina")', () => {
  for (const action of ['create', 'recover']) {
    it(`${action} executa o comando no backend, com terminal`, async () => {
      const { calls, messages, options } = harness();
      assert.equal(await runAdmin([action], options), 0);
      assert.deepEqual(calls, [STATE, `compose exec backend node dist/admin.js ${action}`]);
      assert.deepEqual(messages, []);
    });

    it(`${action} sem terminal usa -T`, async () => {
      const { calls, options } = harness({ interactive: false });
      await runAdmin([action], options);
      assert.equal(calls[1], `compose exec -T backend node dist/admin.js ${action}`);
    });
  }

  for (const argv of [
    [],
    ['apagar'],
    ['toString'],
    ['create', 'SENTINELA-senha'],
    ['recover', '--password=SENTINELA-senha'],
    ['create', '--'],
  ]) {
    it(`recusa "${argv.join(' ')}" sem repetir o argumento e sem chamar o Docker`, async () => {
      const { calls, messages, options } = harness();
      assert.equal(await runAdmin(argv, options), 2);
      assert.deepEqual(calls, []);
      assert.deepEqual(messages, [USAGE]);
    });
  }

  for (const [title, state] of [
    ['backend parado', { running: '\n' }],
    ['Docker com falha', { stateCode: 1, running: '' }],
  ]) {
    it(`${title}: orienta a subir o ambiente, sem executar`, async () => {
      const { calls, messages, options } = harness(state);
      assert.equal(await runAdmin(['create'], options), 1);
      assert.deepEqual(calls, [STATE]);
      assert.deepEqual(messages, [STOPPED]);
    });
  }

  for (const code of [1, 2, 130]) {
    it(`repassa o código ${code} do comando`, async () => {
      const { options } = harness({ code });
      assert.equal(await runAdmin(['recover'], options), code);
    });
  }

  it('como processo, recusa argumento a mais sem ecoá-lo', () => {
    const result = spawnSync(
      process.execPath,
      [`${root}infra/scripts/admin.mjs`, 'create', 'SENTINELA-senha'],
      { encoding: 'utf8' },
    );
    assert.equal(result.status, 2);
    assert.equal(`${result.stdout}${result.stderr}`, `${USAGE}\n`);
  });

  it('os comandos da raiz chamam o script', () => {
    const { scripts } = JSON.parse(readFileSync(`${root}package.json`, 'utf8'));
    assert.equal(scripts['admin:create'], 'node infra/scripts/admin.mjs create');
    assert.equal(scripts['admin:recover'], 'node infra/scripts/admin.mjs recover');
  });

  it('as imagens do backend levam o comando compilado', () => {
    const dockerfile = readFileSync(`${root}apps/backend/Dockerfile`, 'utf8');
    assert.match(dockerfile, /COPY --from=build \/app\/apps\/backend\/dist \.\/dist/);
    assert.match(dockerfile, /COPY --chown=node:node apps\/backend\/ apps\/backend\//);
    const { scripts } = JSON.parse(readFileSync(`${root}apps/backend/package.json`, 'utf8'));
    assert.match(scripts.dev, /^tsc -p tsconfig\.build\.json &&/);
  });
});
