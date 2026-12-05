// Proteções de configuração que nenhum teste de aplicação exercita: nginx do `web` (FR-008, FR-013,
// FR-015) e log do PostgreSQL (research R4).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = (path) => readFileSync(`${root}${path}`, 'utf8');

const REFUSAL = /if\s*\(\s*\$request_uri\s*!~\s*"\^\/api\/"\s*\)\s*\{\s*return\s+404\s*;\s*\}/;
const POSTGRES_SETTINGS = {
  log_statement: 'none',
  log_min_messages: 'log',
  log_min_error_statement: 'panic',
  log_error_verbosity: 'terse',
  log_parameter_max_length_on_error: '0',
};

const directives = (text, name) =>
  [...text.matchAll(new RegExp(`(?<![\\w$])${name}\\s+([^;{}]+);`, 'g'))].map((match) =>
    match[1].trim(),
  );

/** Conteúdo do bloco `location /api/ { ... }`, ou vazio. */
function apiLocation(config) {
  const opening = /location\s+\/api\/\s*\{/.exec(config);
  if (!opening) return '';
  const start = opening.index + opening[0].length;
  let depth = 1;
  for (let index = start; index < config.length; index++) {
    if (config[index] === '{') depth++;
    if (config[index] === '}' && --depth === 0) return config.slice(start, index);
  }
  return '';
}

function nginxProblems(template) {
  const config = template.replace(/#.*$/gm, '');
  const api = apiLocation(config);
  const problems = [];
  const accessLogs = directives(config, 'access_log');
  if (accessLogs.length === 0 || accessLogs.some((value) => value !== 'off')) {
    problems.push('access_log');
  }
  if (directives(config, 'proxy_pass').length !== 1 || directives(api, 'proxy_pass').length !== 1) {
    problems.push('proxy_pass');
  }
  if (!REFUSAL.test(api)) problems.push('request_uri');
  const temporary = directives(config, 'proxy_max_temp_file_size');
  if (directives(api, 'proxy_max_temp_file_size').length === 0 || temporary.some((v) => v !== '0')) {
    problems.push('proxy_max_temp_file_size');
  }
  return problems;
}

/** Itens da lista `command:` do serviço `postgres`. */
function postgresCommand(compose) {
  const service = /^ {2}postgres:\n((?:(?: {4}.*)?\n)*)/m.exec(compose)?.[1] ?? '';
  const list = /^ {4}command:\n((?: {6}.*\n)*)/m.exec(service)?.[1] ?? '';
  return [...list.matchAll(/^ {6}- +["']?([^"'\n#]+?)["']?\s*$/gm)].map((match) => match[1]);
}

/** O PostgreSQL usa a última ocorrência: toda ocorrência precisa ter o valor exigido. */
function postgresProblems(compose) {
  const command = postgresCommand(compose);
  return Object.entries(POSTGRES_SETTINGS)
    .filter(([key, value]) => {
      const found = command.flatMap((item, index) =>
        item.startsWith(`${key}=`) ? [{ item, flagged: command[index - 1] === '-c' }] : [],
      );
      return found.length === 0 || found.some((f) => !f.flagged || f.item !== `${key}=${value}`);
    })
    .map(([key]) => key);
}

const NGINX = `
server {
    access_log off;
    location /api/ {
        if ($request_uri !~ "^/api/") {
            return 404;
        }
        proxy_pass http://$backend;
        proxy_max_temp_file_size 0;
    }
    location / {
        try_files $uri =404;
    }
}
`;

const COMPOSE = `services:
  postgres:
    image: postgres:17
    command:
      - postgres
${Object.entries(POSTGRES_SETTINGS)
  .map(([key, value]) => `      - -c\n      - ${key}=${value}\n`)
  .join('')}    networks: [data]

  other:
    image: x:1
`;

/** Troca obrigatória: uma entrada sintética que não muda nada invalidaria o caso. */
function changed(text, search, replacement) {
  assert.ok(text.includes(search), search);
  return text.replace(search, replacement);
}

describe('verificação do nginx (entradas sintéticas)', () => {
  it('aceita a configuração protegida', () => {
    assert.deepEqual(nginxProblems(NGINX), []);
  });

  for (const [name, search, replacement, expected] of [
    ['sem access_log', 'access_log off;', '', ['access_log']],
    ['com access_log apenas comentado', 'access_log off;', '# access_log off;', ['access_log']],
    [
      'com registro reativado em um location',
      'try_files $uri =404;',
      'access_log /var/log/nginx/access.log;',
      ['access_log'],
    ],
    [
      'com segundo proxy_pass',
      'try_files $uri =404;',
      'proxy_pass http://backend:3000;',
      ['proxy_pass'],
    ],
    ['com proxy_pass fora de /api/', 'location /api/ {', 'location / {', ['proxy_pass', 'request_uri', 'proxy_max_temp_file_size']],
    ['sem a recusa de $request_uri', 'return 404;', '', ['request_uri']],
    ['com recusa de outro prefixo', '"^/api/"', '"^/"', ['request_uri']],
    ['sem proxy_max_temp_file_size', 'proxy_max_temp_file_size 0;', '', ['proxy_max_temp_file_size']],
    [
      'com arquivo temporário permitido',
      'proxy_max_temp_file_size 0;',
      'proxy_max_temp_file_size 1m;',
      ['proxy_max_temp_file_size'],
    ],
  ]) {
    it(`reprova configuração ${name}`, () => {
      assert.deepEqual(nginxProblems(changed(NGINX, search, replacement)), expected);
    });
  }
});

describe('verificação do PostgreSQL (entradas sintéticas)', () => {
  it('aceita os cinco parâmetros', () => {
    assert.deepEqual(postgresProblems(COMPOSE), []);
  });

  for (const [key, value] of Object.entries(POSTGRES_SETTINGS)) {
    it(`reprova ${key} ausente ou com outro valor`, () => {
      const item = `      - -c\n      - ${key}=${value}\n`;
      assert.deepEqual(postgresProblems(changed(COMPOSE, item, '')), [key]);
      assert.deepEqual(postgresProblems(changed(COMPOSE, `${key}=${value}`, `${key}=all`)), [key]);
    });
  }

  it('reprova valor sobrescrito depois, parâmetro sem -c e serviço sem command', () => {
    const override = changed(
      COMPOSE,
      '    networks',
      '      - -c\n      - log_statement=all\n    networks',
    );
    assert.deepEqual(postgresProblems(override), ['log_statement']);
    const unflagged = changed(COMPOSE, '- -c\n      - log_statement', '- log_statement');
    assert.deepEqual(postgresProblems(unflagged), ['log_statement']);
    assert.deepEqual(
      postgresProblems('services:\n  postgres:\n    image: postgres:17\n'),
      Object.keys(POSTGRES_SETTINGS),
    );
  });
});

describe('proteções do repositório', () => {
  it('o nginx do web mantém as proteções', () => {
    assert.deepEqual(nginxProblems(read('apps/web/nginx.conf.template')), []);
  });

  it('o postgres do compose mantém os parâmetros de log', () => {
    assert.deepEqual(postgresProblems(read('compose.yaml')), []);
  });
});
