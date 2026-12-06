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

/** Prazo da interface para parear, desconectar e redefinir senha (plano): o proxy espera mais. */
const INTERFACE_DEADLINE_SECONDS = 125;

/** Segundos de um valor de tempo do nginx (`130s`, `2m`); `undefined` se não for entendido. */
function seconds(value) {
  const match = /^(\d+)(ms|s|m|h)?$/.exec(value);
  if (!match) return undefined;
  const factor = { ms: 0.001, s: 1, m: 60, h: 3600 }[match[2] ?? 's'];
  return Number(match[1]) * factor;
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
  const reads = directives(api, 'proxy_read_timeout').map(seconds);
  if (reads.length !== 1 || !(reads[0] >= INTERFACE_DEADLINE_SECONDS)) {
    problems.push('proxy_read_timeout');
  }
  return problems;
}

/** Corpo de um serviço do compose, sem comentários. */
const serviceBlock = (compose, name) =>
  new RegExp(`^ {2}${name}:\\n((?:(?: {4}.*)?\\n)*)`, 'm').exec(compose.replace(/^\s*#.*\n/gm, ''))?.[1] ??
  '';

/** Corpo de uma chave de um serviço, como `healthcheck` ou `depends_on`. */
const section = (compose, name, key) =>
  new RegExp(`^ {4}${key}:\\n((?: {6}.*\\n)*)`, 'm').exec(serviceBlock(compose, name))?.[1] ?? '';

/** Prazo de subida (FR-026): armazenamento pronto até cerca de 160 s ainda leva ao sucesso. */
const SLOW_HEALTH = ['interval: 2s', 'timeout: 2s', 'retries: 3', 'start_period: 165s'];

const healthProblems = (compose, name, probe) =>
  [probe, ...SLOW_HEALTH].filter(
    (line) => !section(compose, name, 'healthcheck').split('\n').some((found) => found.includes(line)),
  );

/** Itens da lista `command:` de um serviço com PostgreSQL. */
function postgresCommand(compose, name) {
  const service = serviceBlock(compose, name);
  const list = /^ {4}command:\n((?: {6}.*\n)*)/m.exec(service)?.[1] ?? '';
  return [...list.matchAll(/^ {6}- +["']?([^"'\n#]+?)["']?\s*$/gm)].map((match) => match[1]);
}

/** O PostgreSQL usa a última ocorrência: toda ocorrência precisa ter o valor exigido. */
function postgresProblems(compose, name = 'postgres') {
  const command = postgresCommand(compose, name);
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
        proxy_read_timeout 130s;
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
    ['com proxy_pass fora de /api/', 'location /api/ {', 'location / {', ['proxy_pass', 'request_uri', 'proxy_max_temp_file_size', 'proxy_read_timeout']],
    ['sem a recusa de $request_uri', 'return 404;', '', ['request_uri']],
    ['com recusa de outro prefixo', '"^/api/"', '"^/"', ['request_uri']],
    ['sem proxy_max_temp_file_size', 'proxy_max_temp_file_size 0;', '', ['proxy_max_temp_file_size']],
    [
      'com arquivo temporário permitido',
      'proxy_max_temp_file_size 0;',
      'proxy_max_temp_file_size 1m;',
      ['proxy_max_temp_file_size'],
    ],
    ['sem proxy_read_timeout', 'proxy_read_timeout 130s;', '', ['proxy_read_timeout']],
    [
      'com prazo menor que o da interface',
      'proxy_read_timeout 130s;',
      'proxy_read_timeout 30s;',
      ['proxy_read_timeout'],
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

describe('verificação de saúde e dependências (entradas sintéticas)', () => {
  const HEALTH = `services:
  backend:
    healthcheck:
      test: ["CMD", "probe"]
      interval: 2s
      timeout: 2s
      retries: 3
      start_period: 165s
`;

  it('aceita os tempos exigidos', () => {
    assert.deepEqual(healthProblems(HEALTH, 'backend', 'probe'), []);
  });

  for (const line of SLOW_HEALTH) {
    it(`reprova sem ${line}`, () => {
      assert.deepEqual(healthProblems(changed(HEALTH, line, ''), 'backend', 'probe'), [line]);
    });
  }
});

describe('proteções do repositório', () => {
  it('o nginx do web mantém as proteções', () => {
    assert.deepEqual(nginxProblems(read('apps/web/nginx.conf.template')), []);
  });

  it('o postgres do compose mantém os parâmetros de log', () => {
    assert.deepEqual(postgresProblems(read('compose.yaml')), []);
  });

  const compose = read('compose.yaml');

  it('o appdb do compose usa os mesmos parâmetros de log do postgres', () => {
    assert.deepEqual(postgresProblems(compose, 'appdb'), []);
  });

  it('backend e appdb têm o prazo de subida de FR-026', () => {
    assert.deepEqual(healthProblems(compose, 'backend', 'http://127.0.0.1:3000/health/ready'), []);
    assert.deepEqual(healthProblems(compose, 'appdb', '/appdb/provisioned.sh'), []);
  });

  it('o backend não depende de nenhuma parte e a web só espera que ele inicie', () => {
    assert.ok(serviceBlock(compose, 'backend').length > 0);
    assert.doesNotMatch(serviceBlock(compose, 'backend'), /depends_on/);
    assert.match(section(compose, 'web', 'depends_on'), /backend:\n\s+condition: service_started\n/);
  });

  it('o appdb roda com init e reinicia sozinho', () => {
    const appdb = serviceBlock(compose, 'appdb');
    assert.match(appdb, /^ {4}init: true$/m);
    assert.match(appdb, /^ {4}restart: unless-stopped$/m);
  });
});
