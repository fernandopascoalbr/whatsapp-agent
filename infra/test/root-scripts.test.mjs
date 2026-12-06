import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const manifest = (folder) => JSON.parse(readFileSync(`${root}${folder}package.json`, 'utf8'));
const { scripts } = manifest('');

describe('comandos da raiz (contracts/environment.md)', () => {
  it('todos os comandos existem', () => {
    for (const name of [
      'lint',
      'test',
      'build',
      'verify',
      'pipeline',
      'env:up',
      'env:dev',
      'env:ps',
      'env:logs',
      'env:down',
      'env:clean',
      'env:rotate',
      'admin:create',
      'admin:recover',
      'check:env',
      'check:secrets',
      'check:retention',
      'test:storage',
      'test:browser',
      'test:environment',
      'verify:real',
    ]) {
      assert.ok(scripts[name], name);
    }
  });

  it('env:*, admin:* e check:* usam somente Node, sem depender de node_modules', () => {
    for (const [name, command] of Object.entries(scripts)) {
      if (/^(env|admin|check):/.test(name)) assert.match(command, /^node infra\/scripts\/[\w-]+\.mjs/, name);
    }
  });

  it('verify:real roda as três verificações reais, nessa ordem', () => {
    assert.equal(scripts['verify:real'], 'pnpm test:storage && pnpm test:browser && pnpm test:environment');
  });

  it('verify roda lint, testes e build, nessa ordem', () => {
    assert.equal(scripts.verify, 'pnpm lint && pnpm test && pnpm build');
  });

  it('pipeline instala o travado, verifica, constrói e sobe, interrompendo na falha', () => {
    assert.equal(scripts.pipeline, 'pnpm install --frozen-lockfile && pnpm verify && pnpm env:up');
  });

  it('lint, test e build cobrem os três pacotes', () => {
    const packages = ['apps/backend/', 'apps/web/', 'infra/'];
    assert.deepEqual(
      readdirSync(`${root}apps`).filter((name) => existsSync(`${root}apps/${name}/package.json`)).sort(),
      ['backend', 'web'],
    );
    const workspace = readFileSync(`${root}pnpm-workspace.yaml`, 'utf8');
    assert.match(workspace, /- apps\/\*/);
    assert.match(workspace, /- infra/);
    for (const name of ['lint', 'test', 'build']) {
      assert.equal(scripts[name], `pnpm -r run ${name}`);
      for (const folder of packages) assert.ok(manifest(folder).scripts[name], `${folder} ${name}`);
    }
  });

  it('o pipeline é só local: nenhum serviço remoto de verificação ou publicação', () => {
    for (const path of ['.github/workflows', '.gitlab-ci.yml', '.circleci', 'Jenkinsfile', 'azure-pipelines.yml', 'bitbucket-pipelines.yml']) {
      assert.ok(!existsSync(`${root}${path}`), path);
    }
    for (const command of Object.values(scripts)) assert.doesNotMatch(command, /publish|deploy/);
  });
});
