import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { findNoticesProblems, runCheckRetention } from '../scripts/check-retention.mjs';

const TABLES = ['Message', 'MessageUpdate', 'Media', 'Contact', 'Chat', 'Label', 'IsOnWhatsapp'];

const AT = '2026-01-01T12:00:00.000Z';
const NOTICES = {
  total: 2,
  lastReceivedAt: AT,
  types: { 'messages.upsert': { count: 2, lastReceivedAt: AT } },
};

function environment({ counts = {}, notices = JSON.stringify(NOTICES), fail, omit } = {}) {
  return async (args) => {
    const command = args.join(' ');
    if (fail && command.includes(fail)) throw new Error('SENTINELA-erro');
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

  for (const fail of ['postgres', 'backend']) {
    it(`falha ao consultar ${fail} → não aprova`, async () => {
      assert.equal((await run({ fail })).code, 1);
    });
  }
});
