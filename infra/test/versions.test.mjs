import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const NODE_MAJOR = '24';

/** Imagens externas citadas em `FROM`; referências a estágios anteriores não são imagens. */
function dockerfileImages(content) {
  const stages = new Set();
  const images = [];
  for (const match of content.matchAll(/^\s*FROM\s+(?:--\S+\s+)*(\S+)(?:\s+AS\s+(\S+))?/gim)) {
    const [, image, stage] = match;
    if (!stages.has(image.toLowerCase())) images.push(image);
    if (stage) stages.add(stage.toLowerCase());
  }
  return images;
}

function composeImages(content) {
  return [...content.matchAll(/^\s*image:\s*["']?([^\s"'#]+)/gm)].map((match) => match[1]);
}

function unpinned(images) {
  return images.filter((image) => {
    const name = image.split('@')[0];
    const lastSegment = name.slice(name.lastIndexOf('/') + 1);
    const tag = lastSegment.includes(':') ? lastSegment.split(':')[1] : '';
    return tag === '' || tag === 'latest';
  });
}

function nodeMajorProblems({ nvmrc, engines, dockerfiles }) {
  const problems = [];
  if (nvmrc.trim().replace(/^v/, '').split('.')[0] !== NODE_MAJOR) problems.push('.nvmrc');
  const range = />=\s*(\d+)(?:\.\d+)*\s+<\s*(\d+)(?:\.0)*\s*$/.exec(engines);
  if (!range || range[1] !== NODE_MAJOR || Number(range[2]) !== Number(NODE_MAJOR) + 1) {
    problems.push('engines.node');
  }
  for (const [file, content] of Object.entries(dockerfiles)) {
    for (const image of dockerfileImages(content)) {
      const match = /^(?:docker\.io\/(?:library\/)?)?node:(\d+)/.exec(image);
      if (match && match[1] !== NODE_MAJOR) problems.push(file);
    }
  }
  return problems;
}

function pnpmProblems({ packageManager, dockerfiles }) {
  const expected = /^pnpm@(\d+\.\d+\.\d+)/.exec(packageManager)?.[1];
  if (!expected) return ['packageManager'];
  const problems = [];
  for (const [file, content] of Object.entries(dockerfiles)) {
    for (const match of content.matchAll(/\bpnpm@([\w.-]+)/g)) {
      if (match[1] !== expected) problems.push(file);
    }
  }
  return problems;
}

function repositoryFiles() {
  const folders = ['infra/appdb', 'infra/evolution', ...readdirSync(join(root, 'apps')).map((app) => `apps/${app}`)];
  const dockerfiles = {};
  for (const folder of folders) {
    const file = join(root, folder, 'Dockerfile');
    if (existsSync(file)) dockerfiles[relative(root, file)] = readFileSync(file, 'utf8');
  }
  const composeFiles = {};
  for (const name of readdirSync(root).filter((file) => /^compose.*\.ya?ml$/.test(file))) {
    composeFiles[name] = readFileSync(join(root, name), 'utf8');
  }
  const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  return {
    dockerfiles,
    composeFiles,
    nvmrc: readFileSync(join(root, '.nvmrc'), 'utf8'),
    engines: manifest.engines.node,
    packageManager: manifest.packageManager,
  };
}

describe('funções de verificação de versões (entradas sintéticas)', () => {
  it('reprova imagem sem tag ou com latest', () => {
    const images = [
      'nginx',
      'nginx:latest',
      'registry.local:5000/app',
      'postgres@sha256:abc',
      'nginx:1.30.8-alpine',
      'org/app:v2@sha256:abc',
    ];
    assert.deepEqual(unpinned(images), [
      'nginx',
      'nginx:latest',
      'registry.local:5000/app',
      'postgres@sha256:abc',
    ]);
  });

  it('lê imagens de FROM ignorando estágios e opções', () => {
    const content = 'FROM --platform=linux/amd64 node:24 AS base\nFROM base AS dev\nFROM nginx\n';
    assert.deepEqual(dockerfileImages(content), ['node:24', 'nginx']);
  });

  it('lê imagens de arquivos compose', () => {
    const content = 'services:\n  a:\n    image: postgres:17\n  b:\n    image: "redis:latest"\n';
    assert.deepEqual(composeImages(content), ['postgres:17', 'redis:latest']);
  });

  it('aponta divergência da major do Node', () => {
    const problems = nodeMajorProblems({
      nvmrc: '22\n',
      engines: '>=22.0.0 <23',
      dockerfiles: { 'x/Dockerfile': 'FROM node:22.1.0-alpine\n' },
    });
    assert.deepEqual(problems, ['.nvmrc', 'engines.node', 'x/Dockerfile']);
  });

  it('aponta faixa de engines que admite outra major', () => {
    const problems = nodeMajorProblems({ nvmrc: '24', engines: '>=24.4.0 <26', dockerfiles: {} });
    assert.deepEqual(problems, ['engines.node']);
  });

  it('aponta divergência da versão do pnpm', () => {
    const problems = pnpmProblems({
      packageManager: 'pnpm@12.8.1',
      dockerfiles: { 'x/Dockerfile': 'RUN npm install -g pnpm@12.0.0\n' },
    });
    assert.deepEqual(problems, ['x/Dockerfile']);
  });
});

describe('versões do repositório', () => {
  const files = repositoryFiles();

  it('confere os Dockerfiles das partes construídas, inclusive o do appdb', () => {
    assert.deepEqual(Object.keys(files.dockerfiles).sort(), [
      'apps/backend/Dockerfile',
      'apps/web/Dockerfile',
      'infra/appdb/Dockerfile',
      'infra/evolution/Dockerfile',
    ]);
  });

  it('toda imagem tem versão explícita e nunca latest', () => {
    const sources = [
      ...Object.entries(files.dockerfiles).map(([file, text]) => [file, dockerfileImages(text)]),
      ...Object.entries(files.composeFiles).map(([file, text]) => [file, composeImages(text)]),
    ];
    for (const [file, images] of sources) assert.deepEqual(unpinned(images), [], file);
  });

  it('a major do Node é a mesma no .nvmrc, em engines e nos Dockerfiles', () => {
    assert.deepEqual(nodeMajorProblems(files), []);
  });

  it('a versão do pnpm é a mesma em packageManager e nos Dockerfiles', () => {
    assert.deepEqual(pnpmProblems(files), []);
  });
});
