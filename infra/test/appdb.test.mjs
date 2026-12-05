// Imagem e scripts do armazenamento da aplicação (contracts/environment.md, FR-019 e FR-020). O
// comportamento com o PostgreSQL real é provado por test:storage e test:environment.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const folder = fileURLToPath(new URL('../appdb/', import.meta.url));
const read = (name) => (existsSync(`${folder}${name}`) ? readFileSync(`${folder}${name}`, 'utf8') : '');
/** Sem comentários de shell nem de SQL. */
const code = (name) => read(name).replace(/^\s*(#|-- ).*$/gm, '');

const SCRIPTS = ['start.sh', 'provision.sh', 'provisioned.sh', 'rotate.sh'];

describe('imagem do appdb', () => {
  const dockerfile = code('Dockerfile');

  it('deriva da imagem do PostgreSQL com tag explícita', () => {
    assert.match(dockerfile, /^FROM postgres:17\.12-alpine3\.24$/m);
    assert.equal(dockerfile.match(/^FROM /gm).length, 1);
  });

  it('copia os scripts para /appdb, legíveis e executáveis independentemente do host', () => {
    for (const name of SCRIPTS) assert.ok(dockerfile.includes(`infra/appdb/${name}`), name);
    assert.match(dockerfile, /chmod 755 \/appdb \/appdb\/\*\.sh/);
    assert.match(dockerfile, /^ENTRYPOINT \["\/appdb\/start\.sh"\]$/m);
  });
});

describe('scripts do appdb', () => {
  for (const name of SCRIPTS) {
    it(`${name} tem sintaxe de sh válida`, () => {
      const result = spawnSync('sh', ['-n', `${folder}${name}`], { encoding: 'utf8' });
      assert.equal(result.status, 0, result.stderr);
    });

    it(`${name} só escreve mensagens constantes`, () => {
      for (const [line] of code(name).matchAll(/^.*\b(echo|printf)\b.*$/gm)) {
        assert.doesNotMatch(line, /\$/, line.trim());
      }
    });

    it(`${name} não põe senha na linha de comando`, () => {
      assert.doesNotMatch(code(name), /(--set|--variable|-v)[ =]\S*password=/i);
      assert.doesNotMatch(code(name), /PGPASSWORD|--password=/);
    });
  }

  it('start.sh gera senha aleatória, dispara o provisionamento desacoplado e entrega ao PostgreSQL', () => {
    const start = code('start.sh');
    assert.match(start, /POSTGRES_PASSWORD=.*\/dev\/urandom/);
    // Em subshell: o processo passa ao init, e o PostgreSQL não herda um filho desconhecido.
    assert.match(start, /\(\s*\/appdb\/provision\.sh &\s*\)/);
    assert.match(start, /^exec docker-entrypoint\.sh "\$@"$/m);
  });

  const provision = code('provision.sh');

  it('provision.sh só cria o que não existe', () => {
    assert.match(provision, /CREATE ROLE app_backend[\s\S]*?WHERE NOT EXISTS[\s\S]*?\\gexec/);
    assert.match(provision, /CREATE DATABASE app OWNER app_backend[\s\S]*?WHERE NOT EXISTS[\s\S]*?\\gexec/);
  });

  it('provision.sh cria o usuário sem poderes administrativos', () => {
    const statement = /CREATE ROLE app_backend[^']*/.exec(provision)?.[0] ?? '';
    for (const attribute of ['LOGIN', 'NOSUPERUSER', 'NOCREATEDB', 'NOCREATEROLE', 'NOREPLICATION']) {
      assert.match(statement, new RegExp(`\\b${attribute}\\b`), attribute);
    }
    assert.match(provision, /REVOKE CONNECT, TEMPORARY ON DATABASE app FROM PUBLIC;/);
  });

  it('provision.sh nunca altera a senha de um usuário existente', () => {
    const changes = [...provision.matchAll(/ALTER (ROLE|USER)[^;]*/g)].map((match) => match[0]);
    assert.deepEqual(changes, ['ALTER ROLE appdb_admin PASSWORD NULL']);
  });

  it('provision.sh lê a senha do ambiente, descarta a saída do psql e repete até conseguir', () => {
    assert.match(provision, /\\getenv password APP_DB_PASSWORD/);
    assert.match(provision, /psql[^\n]*(\\\n[^\n]*)*>\/dev\/null 2>&1/);
    assert.match(provision, /until [\s\S]*pg_isready[\s\S]*--host=127\.0\.0\.1[\s\S]*sleep 2/);
  });

  it('provisioned.sh confere TCP, usuário, banco e dono', () => {
    const check = code('provisioned.sh');
    assert.match(check, /pg_isready[^\n]*--host=127\.0\.0\.1[^\n]*--username=appdb_admin/);
    assert.match(check, /datname = 'app'[\s\S]*rolname = 'app_backend'/);
    assert.doesNotMatch(check, /CREATE|ALTER|DROP/);
  });

  it('rotate.sh troca só a senha do backend, com saída constante e falha visível', () => {
    const rotate = code('rotate.sh');
    assert.match(rotate, /\\getenv password APP_DB_PASSWORD/);
    const changes = [...rotate.matchAll(/ALTER (ROLE|USER)[^;]*/g)].map((match) => match[0]);
    assert.deepEqual(changes, ["ALTER ROLE app_backend PASSWORD :'password'"]);
    assert.match(rotate, />\/dev\/null 2>&1/);
    assert.match(rotate, /ON_ERROR_STOP=1/);
    assert.match(rotate, /exit 1/);
  });
});
