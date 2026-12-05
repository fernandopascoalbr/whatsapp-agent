import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { findNoticesProblems, MIGRATIONS, runCheckRetention } from '../scripts/check-retention.mjs';

const TABLES = ['Message', 'MessageUpdate', 'Media', 'Contact', 'Chat', 'Label', 'IsOnWhatsapp'];

const AT = '2026-01-01T12:00:00.000Z';
const NOTICES = {
  total: 2,
  lastReceivedAt: AT,
  types: { 'messages.upsert': { count: 2, lastReceivedAt: AT } },
};

const DATABASES = ['app', 'postgres'];
const INVENTORY = [
  'schema|public',
  'relation|public.notice|r',
  'relation|public.notice_pkey|i',
  'relation|public.schema_migration|r',
  'relation|public.schema_migration_pkey|i',
  'column|public.notice.type|text',
  'column|public.notice.count|bigint',
  'column|public.notice.last_received_at|timestamp(3) with time zone',
  'column|public.schema_migration.version|integer',
  'column|public.schema_migration.name|text',
  'largeobjects|0',
];
const ROWS = {
  'public.notice': 2,
  'public.schema_migration': 2,
  'invalid|public.notice.type': 0,
  'invalid|public.notice.count': 0,
  'invalid|public.schema_migration': 0,
};

/** Respostas do `psql` do appdb, pelo soquete local. */
function appdb(args, { databases = DATABASES, outside = [], inventory = INVENTORY, rows = ROWS }) {
  assert.deepEqual(args.slice(0, 7), ['compose', 'exec', '-T', 'appdb', 'psql', '-U', 'appdb_admin']);
  const database = args[args.indexOf('-d') + 1];
  const query = args.at(-1);
  if (query.includes('pg_database')) return databases.join('\n');
  if (database === 'postgres') return outside.join('\n');
  assert.equal(database, 'app');
  if (query.includes('pg_largeobject_metadata')) return inventory.join('\n');
  return Object.entries(rows)
    .map(([key, value]) => `${key}|${value}`)
    .join('\n');
}

function environment({
  counts = {},
  notices = JSON.stringify(NOTICES),
  fail,
  omit,
  storage = {},
} = {}) {
  return async (args) => {
    const command = args.join(' ');
    if (fail && command.includes(fail)) throw new Error('SENTINELA-erro');
    if (command.startsWith('compose exec -T appdb ')) return appdb(args, storage);
    if (command.startsWith('compose exec -T postgres psql ')) {
      const query = args.at(-1);
      for (const table of TABLES) assert.ok(query.includes(`from "${table}"`), table);
      return TABLES.filter((table) => table !== omit)
        .map((table) => `${table}|${counts[table] ?? 0}`)
        .join('\n');
    }
    if (command === 'compose exec -T backend find /data -maxdepth 1 -name notices.json') {
      return notices === null ? '' : '/data/notices.json\n';
    }
    if (command === 'compose exec -T backend cat /data/notices.json') return notices;
    throw new Error(`comando inesperado: ${command}`);
  };
}

async function run(options) {
  const output = [];
  const code = await runCheckRetention({
    exec: environment(options),
    log: (line) => output.push(line),
  });
  const text = output.join('\n');
  assert.doesNotMatch(text, /SENTINELA/);
  return { code, text };
}

describe('check:retention', () => {
  it('tabelas vazias e notices.json conforme → 0, imprimindo contagens', async () => {
    const { code, text } = await run();
    assert.equal(code, 0, text);
    for (const table of TABLES) assert.match(text, new RegExp(`${table}: 0\\b`));
    assert.match(text, /notices\.json.*total=2/);
  });

  it('sem notices.json (nenhum aviso) → 0', async () => {
    assert.equal((await run({ notices: null })).code, 0);
  });

  for (const table of TABLES) {
    it(`linha em ${table} → reprova`, async () => {
      const { code, text } = await run({ counts: { [table]: 3 } });
      assert.equal(code, 1);
      assert.match(text, new RegExp(`${table}: 3\\b`));
    });
  }

  it('tabela sem contagem → reprova', async () => {
    assert.equal((await run({ omit: 'Chat' })).code, 1);
  });

  const invalid = {
    'JSON inválido': '{SENTINELA',
    'campo a mais': JSON.stringify({ ...NOTICES, sender: 'SENTINELA' }),
    'tipo fora do conjunto': JSON.stringify({ ...NOTICES, types: { SENTINELA: { count: 2, lastReceivedAt: AT } } }),
    'campo a mais no tipo': JSON.stringify({ ...NOTICES, types: { other: { count: 2, lastReceivedAt: AT, name: 'SENTINELA' } } }),
    'horário textual': JSON.stringify({ ...NOTICES, lastReceivedAt: 'SENTINELA' }),
    'contagem textual': JSON.stringify({ ...NOTICES, total: 'SENTINELA' }),
    'total diferente da soma': JSON.stringify({ ...NOTICES, total: 5 }),
    nulo: 'null',
  };
  for (const [name, notices] of Object.entries(invalid)) {
    it(`notices.json com ${name} → reprova sem repetir o conteúdo`, async () => {
      assert.equal((await run({ notices })).code, 1);
    });
  }

  it('aceita o registro zerado', () => {
    assert.deepEqual(findNoticesProblems('{"total":0,"lastReceivedAt":null,"types":{}}'), []);
  });

  for (const part of ['postgres', 'backend', 'appdb']) {
    it(`falha ao consultar ${part} → não aprova`, async () => {
      assert.equal((await run({ fail: `exec -T ${part} ` })).code, 1);
    });
  }
});

describe('check:retention no armazenamento da aplicação', () => {
  it('somente o declarado → 0, imprimindo contagens', async () => {
    const { code, text } = await run();
    assert.equal(code, 0, text);
    assert.match(text, /appdb: app\.public\.notice: 2 linha/);
    assert.match(text, /appdb: app\.public\.schema_migration: 2 linha/);
  });

  const extra = (line) => ({ inventory: [...INVENTORY, line] });
  const replaced = (from, to) => ({
    inventory: INVENTORY.map((line) => (line === from ? to : line)),
  });
  const without = (gone) => ({ inventory: INVENTORY.filter((line) => line !== gone) });
  const rows = (changes) => ({ rows: { ...ROWS, ...changes } });

  for (const [name, storage, place] of [
    ['banco não declarado', { databases: [...DATABASES, 'outro'] }, /banco outro/],
    ['banco da aplicação ausente', { databases: ['postgres'] }, /banco app/],
    ['relação no banco postgres', { outside: ['public.sentinela'] }, /postgres\.public\.sentinela/],
    ['schema não declarado', extra('schema|oculto'), /app\.oculto/],
    ['tabela não declarada', extra('relation|public.outra|r'), /app\.public\.outra/],
    ['visão não declarada', extra('relation|public.visao|v'), /app\.public\.visao/],
    ['sequência não declarada', extra('relation|public.seq|S'), /app\.public\.seq/],
    ['tabela declarada com outra natureza', replaced('relation|public.notice|r', 'relation|public.notice|v'), /app\.public\.notice/],
    ['coluna não declarada', extra('column|public.notice.contato|text'), /app\.public\.notice\.contato/],
    ['coluna com outro tipo', replaced('column|public.notice.count|bigint', 'column|public.notice.count|text'), /app\.public\.notice\.count/],
    ['coluna declarada ausente', without('column|public.schema_migration.name|text'), /app\.public\.schema_migration\.name/],
    ['relação declarada ausente', without('relation|public.notice_pkey|i'), /app\.public\.notice_pkey/],
    ['função própria', extra('function|public.copia'), /app\.public\.copia/],
    ['objeto grande', replaced('largeobjects|0', 'largeobjects|3'), /objeto.*3/],
    ['tipo de aviso fora do conjunto', rows({ 'invalid|public.notice.type': 1 }), /app\.public\.notice\.type: 1/],
    ['contagem negativa', rows({ 'invalid|public.notice.count': 2 }), /app\.public\.notice\.count: 2/],
    ['versão não declarada', rows({ 'invalid|public.schema_migration': 1 }), /app\.public\.schema_migration: 1/],
    ['contagem ausente', { rows: { 'public.notice': 0 } }, /sem contagem/],
    ['linha de inventário irreconhecível', extra('outra coisa'), /inventário/],
  ]) {
    it(`reprova indicando o local: ${name}`, async () => {
      const { code, text } = await run({ storage });
      assert.equal(code, 1, text);
      assert.match(text, place);
    });
  }

  it('as consultas de valores devolvem somente contagens', async () => {
    const queries = [];
    const base = environment();
    await runCheckRetention({
      exec: async (args) => {
        if (args.includes('appdb')) queries.push(args.at(-1));
        return base(args);
      },
      log: () => {},
    });
    const values = queries.find((query) => query.includes('FROM public.notice'));
    for (const select of values.split(/UNION ALL/i)) assert.match(select, /count\(\*\)/i);
    assert.doesNotMatch(values, /SELECT\s+\*/i);
  });

  it('declara as mesmas etapas que o backend aplica', () => {
    const folder = fileURLToPath(new URL('../../apps/backend/src/storage/migrations/', import.meta.url));
    const declared = readdirSync(folder)
      .filter((file) => /^\d{4}-.*\.ts$/.test(file))
      .sort()
      .map((file) => {
        const source = readFileSync(`${folder}${file}`, 'utf8');
        const version = Number(/version: (\d+),/.exec(source)?.[1]);
        const name = /name: '([\w-]+)',/.exec(source)?.[1];
        assert.equal(version, Number(file.slice(0, 4)), file);
        assert.equal(`${file.slice(0, 4)}-${name}.ts`, file);
        return [version, name];
      });
    assert.deepEqual(MIGRATIONS, declared);
  });
});
