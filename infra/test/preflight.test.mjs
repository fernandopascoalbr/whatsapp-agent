import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const script = fileURLToPath(new URL('../scripts/preflight.mjs', import.meta.url));
const exampleFile = fileURLToPath(new URL('../../.env.example', import.meta.url));

const SECRETS = [
  'EVOLUTION_API_KEY',
  'WEBHOOK_SECRET',
  'POSTGRES_PASSWORD',
  'APP_DB_PASSWORD',
];

// Valores fictícios, com um marcador para detectar qualquer impressão.
const VALID = {
  EVOLUTION_API_KEY: 'SENTINELA-evolution',
  WEBHOOK_SECRET: 'SENTINELA-webhook',
  POSTGRES_PASSWORD: 'SENTINELA_postgres-1',
  APP_DB_PASSWORD: 'SENTINELA-appdb 1!',
};

let folder;
let counter = 0;
before(() => (folder = mkdtempSync(join(tmpdir(), 'preflight-'))));
after(() => rmSync(folder, { recursive: true, force: true }));

function envFile(values) {
  const file = join(folder, `env-${(counter += 1)}`);
  const text = Object.entries(values)
    .map(([name, value]) => `${name}='${value}'`)
    .join('\n');
  writeFileSync(file, `${text}\n`);
  return file;
}

function run(file, shell = {}) {
  const result = spawnSync(process.execPath, [script, file], { env: shell, encoding: 'utf8' });
  return { code: result.status, output: result.stdout + result.stderr };
}

function assertRejected(result, names) {
  assert.notEqual(result.code, 0);
  for (const name of names) assert.match(result.output, new RegExp(`\\b${name}\\b`));
  for (const name of Object.keys(VALID).filter((item) => !names.includes(item))) {
    assert.doesNotMatch(result.output, new RegExp(`- ${name}\\b`));
  }
  assert.doesNotMatch(result.output, /SENTINELA/);
}

describe('preflight', () => {
  it('aceita configuração válida, sem imprimir valores', () => {
    const result = run(envFile({ ...VALID, WEB_PORT: '9090' }));
    assert.equal(result.code, 0, result.output);
    assert.doesNotMatch(result.output, /SENTINELA/);
  });

  it('aceita WEB_PORT ausente ou vazio (opcional)', () => {
    assert.equal(run(envFile(VALID)).code, 0);
    assert.equal(run(envFile({ ...VALID, WEB_PORT: '' })).code, 0);
  });

  for (const name of SECRETS) {
    it(`reprova ${name} ausente`, () => {
      const values = { ...VALID };
      delete values[name];
      assertRejected(run(envFile(values)), [name]);
    });
    it(`reprova ${name} vazio ou só com espaços`, () => {
      assertRejected(run(envFile({ ...VALID, [name]: '' })), [name]);
      assertRejected(run(envFile({ ...VALID, [name]: '   ' })), [name]);
    });
    it(`reprova ${name} com valor de exemplo`, () => {
      const result = run(envFile({ ...VALID, [name]: 'CHANGE_ME_SENTINELA' }));
      assertRejected(result, [name]);
    });
    it(`reprova ${name} contendo $`, () => {
      assertRejected(run(envFile({ ...VALID, [name]: 'SENTINELA$x' })), [name]);
    });
  }

  it('reprova POSTGRES_PASSWORD fora do alfabeto permitido', () => {
    for (const value of ['SENTINELA@x', 'SENTINELA x', 'SENTINELA/x', 'SENTINELAç']) {
      assertRejected(run(envFile({ ...VALID, POSTGRES_PASSWORD: value })), ['POSTGRES_PASSWORD']);
    }
  });

  it('AI_TOKEN_KEY é opcional e, quando presente, deve ter 64 hexadecimais (sem imprimir o valor)', () => {
    assert.equal(run(envFile({ ...VALID, AI_TOKEN_KEY: '' })).code, 0);
    assert.equal(run(envFile({ ...VALID, AI_TOKEN_KEY: 'ab'.repeat(32) })).code, 0);
    for (const value of ['SENTINELA-curta', 'zz'.repeat(32), 'ab'.repeat(33), 'CHANGE_ME_ai_token_key']) {
      assertRejected(run(envFile({ ...VALID, AI_TOKEN_KEY: value })), ['AI_TOKEN_KEY']);
    }
    assertRejected(run(envFile(VALID), { AI_TOKEN_KEY: 'SENTINELA-shell' }), ['AI_TOKEN_KEY']);
  });

  it('reprova WEB_PORT fora de 1024-65535 ou não inteiro', () => {
    for (const value of ['80', '1023', '65536', '8080.5', 'SENTINELA', '$PORT']) {
      assertRejected(run(envFile({ ...VALID, WEB_PORT: value })), ['WEB_PORT']);
    }
    for (const value of ['1024', '65535']) {
      assert.equal(run(envFile({ ...VALID, WEB_PORT: value })).code, 0);
    }
  });

  it('lista todos os itens com problema de uma vez', () => {
    const result = run(
      envFile({ EVOLUTION_API_KEY: '', WEBHOOK_SECRET: 'CHANGE_ME_x', WEB_PORT: '1' }),
    );
    assertRejected(result, [...SECRETS, 'WEB_PORT']);
  });

  it('variável do shell prevalece sobre o arquivo', () => {
    const file = envFile({ ...VALID, EVOLUTION_API_KEY: 'CHANGE_ME_x' });
    assert.equal(run(file, { EVOLUTION_API_KEY: 'SENTINELA-shell' }).code, 0);
    assertRejected(run(envFile(VALID), { WEBHOOK_SECRET: '' }), ['WEBHOOK_SECRET']);
  });

  it('aceita um .env da 002 em que OPERATOR_SECRET sobrou, com qualquer valor (US3.2)', () => {
    for (const value of ['SENTINELA-antigo', 'CHANGE_ME_operator_secret', '', 'SENTINELA$x']) {
      const result = run(envFile({ ...VALID, OPERATOR_SECRET: value }));
      assert.equal(result.code, 0, result.output);
      assert.doesNotMatch(result.output, /OPERATOR_SECRET|SENTINELA/);
    }
  });

  it('arquivo .env inexistente: avisa e lista todos os obrigatórios', () => {
    const result = run(join(folder, 'nao-existe'));
    assertRejected(result, SECRETS);
    assert.match(result.output, /\.env\.example/);
  });
});

describe('.env.example', () => {
  const text = () => readFileSync(exampleFile, 'utf8');

  it('não pede o segredo de operador, que deixou de existir (FR-015)', () => {
    assert.doesNotMatch(text(), /OPERATOR|operador/i);
    const compose = readFileSync(fileURLToPath(new URL('../../compose.yaml', import.meta.url)), 'utf8');
    assert.doesNotMatch(compose, /OPERATOR/);
  });

  it('declara exatamente os itens do contrato', () => {
    assert.deepEqual(Object.keys(parseEnv(text())).sort(), [...SECRETS, 'AI_TOKEN_KEY', 'WEB_PORT'].sort());
  });

  it('todo item tem comentário com descrição e indica se é obrigatório ou opcional', () => {
    let comment = [];
    for (const line of text().split('\n')) {
      if (line.startsWith('#')) {
        comment.push(line.replace(/^#\s*/, ''));
        continue;
      }
      const name = /^([A-Z_]+)=/.exec(line)?.[1];
      if (name) {
        const block = comment.join(' ');
        const expected = ['WEB_PORT', 'AI_TOKEN_KEY'].includes(name) ? /\bopcional\b/i : /\bobrigatório\b/i;
        assert.match(block, expected, name);
        assert.ok(block.replace(/obrigatório|opcional/gi, '').trim().length > 20, name);
      }
      comment = [];
    }
  });

  it('todo segredo começa com CHANGE_ME e não passa no preflight', () => {
    const values = parseEnv(text());
    for (const name of SECRETS) assert.match(values[name], /^CHANGE_ME/, name);
    const result = run(exampleFile);
    assert.notEqual(result.code, 0);
    assert.doesNotMatch(result.output, /CHANGE_ME_/);
  });
});
