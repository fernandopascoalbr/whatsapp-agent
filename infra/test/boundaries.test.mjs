// Regras de dependência da web e do backend (FR-003): `B1`-`B6` em contracts/storage.md e `W1`-`W5`
// em contracts/ui.md da feature 002. Cada violação nomeia o arquivo e a regra. O que cada regra
// protege está em docs/organization.md.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { posix } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = fileURLToPath(new URL('../../', import.meta.url));

const NETWORK_GLOBALS = ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource'];
const GLOBAL_OBJECTS = ['globalThis', 'window', 'self'];

/** Especificadores de `import`, `export from` e `import()`, e os usos de rede de um arquivo. */
function inspect(file, source) {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const imports = [];
  const network = new Set();

  function visit(node) {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier) {
      imports.push(node.moduleSpecifier.text);
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
      imports.push(node.argument.literal.text);
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      ts.isStringLiteralLike(node.arguments[0])
    ) {
      imports.push(node.arguments[0].text);
    } else if (ts.isIdentifier(node)) {
      const { parent } = node;
      const isMember = ts.isPropertyAccessExpression(parent) && parent.name === node;
      if (node.text === 'sendBeacon') network.add(node.text);
      if (NETWORK_GLOBALS.includes(node.text)) {
        const isGlobalMember = isMember && GLOBAL_OBJECTS.includes(parent.expression.getText());
        const isName =
          (ts.isPropertyAssignment(parent) ||
            ts.isPropertySignature(parent) ||
            ts.isMethodDeclaration(parent) ||
            ts.isMethodSignature(parent) ||
            ts.isPropertyDeclaration(parent)) &&
          parent.name === node;
        if (isGlobalMember || (!isMember && !isName)) network.add(node.text);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  return { imports, network: [...network] };
}

/** Caminho relativo a `src/`, sem extensão, do alvo de um import relativo; `undefined` para pacotes. */
function targetOf(file, specifier) {
  if (!specifier.startsWith('.')) return undefined;
  return posix.join(posix.dirname(file), specifier).replace(/\.(m?[jt]sx?)$/, '');
}

const parts = (path) => path.split('/');
const areaOf = (path) => (parts(path)[0] === 'features' ? parts(path)[1] : undefined);
const topOf = (path) => (parts(path).length > 1 ? parts(path)[0] : undefined);

/** `true` quando o alvo é a entrada pública (`index`) da pasta `folder`. */
const isEntry = (target, folder) => target === folder || target === `${folder}/index`;

function backendImportRules(file, specifier) {
  const found = [];
  if (/^pg($|\/|-)/.test(specifier) && topOf(file) !== 'storage') found.push('B3-storage');
  const target = targetOf(file, specifier);
  if (target === undefined) return found;
  const [top, second] = parts(target);
  const area = areaOf(target);
  if (areaOf(file) && area && area !== areaOf(file) && !isEntry(target, `features/${area}`)) {
    found.push('B1-area');
  }
  if (topOf(file) === 'shared' && ['features', 'integrations', 'storage'].includes(top)) {
    found.push('B2-shared');
  }
  if (top === 'storage' && topOf(file) !== 'storage' && !isEntry(target, 'storage')) {
    found.push('B3-storage');
  }
  if (top === 'integrations') {
    const folder = `integrations/${second}`;
    if (!file.startsWith(`${folder}/`) && !isEntry(target, folder)) found.push('B4-integration');
  }
  if (['storage', 'integrations'].includes(topOf(file)) && top === 'features') {
    found.push('B5-direction');
  }
  return found;
}

function webImportRules(file, specifier) {
  const found = [];
  const target = targetOf(file, specifier);
  if (target === undefined) return found;
  const [top] = parts(target);
  const area = areaOf(target);
  const outside = area && area !== areaOf(file) && !isEntry(target, `features/${area}`);
  if (areaOf(file) && outside) found.push('W1-area');
  if (topOf(file) === 'shared' && ['features', 'app'].includes(top)) found.push('W2-shared');
  if (topOf(file) === 'features' && top === 'app') found.push('W4-app');
  if (topOf(file) === 'app' && outside) found.push('W4-app');
  return found;
}

const APPS = {
  backend: {
    importRules: backendImportRules,
    networkRule: ['B4-integration', (file) => topOf(file) === 'integrations'],
    layoutRule: 'B6-layout',
    looseFiles: (name) => ['main.ts', 'admin.ts', 'app.ts', 'app.module.ts'].includes(name),
  },
  web: {
    importRules: webImportRules,
    networkRule: ['W3-api', (file) => file.startsWith('shared/api/')],
    layoutRule: 'W5-layout',
    looseFiles: (name) => name === 'main.tsx' || name.endsWith('.d.ts'),
  },
};

/**
 * `files`: caminho relativo a `src/` → conteúdo. `emptyFolders`: pastas sem nenhum arquivo.
 * Devolve `arquivo: regra (motivo)`.
 */
export function findViolations(app, files, emptyFolders = []) {
  const rules = APPS[app];
  const found = new Set();
  const report = (file, rule, detail) => found.add(`apps/${app}/src/${file}: ${rule} (${detail})`);

  for (const [file, source] of Object.entries(files)) {
    if (!file.includes('/') && !rules.looseFiles(file)) {
      report(file, rules.layoutRule, 'arquivo solto em src/');
    }
    if (!/\.[cm]?[jt]sx?$/.test(file)) continue;
    const { imports, network } = inspect(file, source);
    for (const specifier of imports) {
      for (const rule of rules.importRules(file, specifier)) report(file, rule, `importa ${specifier}`);
    }
    const [rule, allowed] = rules.networkRule;
    if (!allowed(file)) for (const name of network) report(file, rule, `usa ${name}`);
  }
  for (const folder of emptyFolders) report(folder, rules.layoutRule, 'pasta vazia');
  return [...found];
}

function readTree(app) {
  const base = `${root}apps/${app}/src`;
  const files = {};
  const emptyFolders = [];
  function walk(folder) {
    let count = 0;
    for (const entry of readdirSync(posix.join(base, folder), { withFileTypes: true })) {
      const path = posix.join(folder, entry.name);
      if (entry.isDirectory()) {
        count += walk(path);
      } else if (entry.name !== '.DS_Store') {
        files[path] = readFileSync(posix.join(base, path), 'utf8');
        count += 1;
      }
    }
    if (count === 0 && folder !== '') emptyFolders.push(folder);
    return count;
  }
  if (existsSync(base)) walk('');
  return { files, emptyFolders };
}

/** Um caso sintético por forma de violar cada regra: arquivo, conteúdo e regra esperada. */
const BACKEND_CASES = [
  ['B1-area', 'features/status/a.ts', "import { x } from '../notices/notices.controller.js';"],
  ['B1-area', 'features/status/a.ts', "export { x } from '../session/guard.js';"],
  ['B1-area', 'features/status/a.ts', "const x = await import('../accounts/accounts.js');"],
  ['B1-area', 'features/status/a.ts', "let x: import('../accounts/accounts.js').Accounts;"],
  ['B2-shared', 'shared/a.ts', "import { x } from '../features/status/index.js';"],
  ['B2-shared', 'shared/a.ts', "import type { S } from '../storage/index.js';"],
  ['B2-shared', 'shared/a.ts', "import { x } from '../integrations/evolution/index.js';"],
  ['B3-storage', 'features/notices/a.ts', "import pg from 'pg';"],
  ['B3-storage', 'shared/a.ts', "import type { Pool } from 'pg';"],
  ['B3-storage', 'features/notices/a.ts', "import { x } from '../../storage/postgres-storage.js';"],
  ['B3-storage', 'app.module.ts', "import { x } from './storage/storage.module.js';"],
  ['B4-integration', 'features/status/a.ts', "await fetch('http://x');"],
  ['B4-integration', 'shared/a.ts', "const call = globalThis.fetch;"],
  [
    'B4-integration',
    'features/session/a.ts',
    "import { x } from '../../integrations/evolution/client.js';",
  ],
  ['B5-direction', 'storage/a.ts', "import { x } from '../features/notices/index.js';"],
  ['B5-direction', 'integrations/evolution/a.ts', "import { x } from '../../features/session/index.js';"],
  ['B6-layout', 'solto.ts', 'export const x = 1;'],
];

const WEB_CASES = [
  ['W1-area', 'features/status/A.tsx', "import { x } from '../notices/NoticesTable';"],
  ['W1-area', 'features/session/A.tsx', "export * from '../accounts/SignIn';"],
  ['W2-shared', 'shared/ui/A.tsx', "import { x } from '../../features/status';"],
  ['W2-shared', 'shared/alerts/a.ts', "import { x } from '../../app/App';"],
  ['W3-api', 'features/status/a.ts', "await fetch('/api/health');"],
  ['W3-api', 'shared/polling/a.ts', 'new XMLHttpRequest();'],
  ['W3-api', 'app/a.ts', "new window.WebSocket('/x');"],
  ['W3-api', 'features/notices/a.ts', "new EventSource('/x');"],
  ['W3-api', 'features/notices/a.ts', "navigator.sendBeacon('/x');"],
  ['W4-app', 'features/status/A.tsx', "import { x } from '../../app/App';"],
  ['W4-app', 'app/App.tsx', "import { x } from '../features/status/StatusPanel';"],
  ['W5-layout', 'App.tsx', 'export const x = 1;'],
];

const ALLOWED = {
  backend: {
    'main.ts': "import { createApp } from './app.js';",
    'admin.ts':
      "import { x } from './features/accounts/index.js';\nimport { y } from './storage/index.js';",
    'app.module.ts': "import { S } from './features/status/index.js';\nimport 'express';",
    'features/status/a.ts':
      "import { x } from '../accounts/index.js';\nimport { y } from './b.js';\nimport { z } from '../../storage/index.js';\nimport { i } from '../../integrations/evolution/index.js';\nimport { s } from '../../shared/log.js';\n// fetch em comentário\nconst path = '/instance/fetchInstances';\nrepo.fetch();",
    'storage/a.ts': "import pg from 'pg';\nimport { x } from './b.js';\nimport { s } from '../shared/log.js';",
    'integrations/evolution/client.ts': "await fetch('http://x');",
  },
  web: {
    'main.tsx': "import { App } from './app/App';",
    'vite-env.d.ts': '',
    'app/App.tsx': "import { x } from '../features/status';\nimport { y } from '../features/notices/index';",
    'features/session/A.tsx': "import { x } from '../notices';\nimport { api } from '../../shared/api';",
    'shared/api/a.ts': "await fetch('/api/health');",
  },
};

describe('regras de dependência (entradas sintéticas)', () => {
  for (const [app, cases] of [
    ['backend', BACKEND_CASES],
    ['web', WEB_CASES],
  ]) {
    for (const [rule, file, source] of cases) {
      it(`${rule}: ${file} com ${source}`, () => {
        const found = findViolations(app, { [file]: source });
        assert.equal(found.length, 1, found.join('\n'));
        assert.ok(found[0].startsWith(`apps/${app}/src/${file}: ${rule} (`), found[0]);
      });
    }

    it(`${app}: pasta vazia é reprovada pela regra de leiaute`, () => {
      const rule = app === 'web' ? 'W5-layout' : 'B6-layout';
      assert.deepEqual(findViolations(app, {}, ['features/futura']), [
        `apps/${app}/src/features/futura: ${rule} (pasta vazia)`,
      ]);
    });

    it(`${app}: aprova os usos permitidos`, () => {
      assert.deepEqual(findViolations(app, ALLOWED[app]), []);
    });
  }
});

describe('regras de dependência (repositório)', () => {
  for (const app of Object.keys(APPS)) {
    it(`apps/${app}/src respeita todas as regras`, () => {
      const { files, emptyFolders } = readTree(app);
      assert.ok(Object.keys(files).length > 0);
      const found = findViolations(app, files, emptyFolders);
      assert.equal(found.length, 0, `\n${found.join('\n')}`);
    });
  }
});
