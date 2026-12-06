import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  findNoticesProblems,
  inventoryProblems,
  MIGRATIONS,
  rowProblems,
  runCheckRetention,
} from '../scripts/check-retention.mjs';

const TABLES = ['Message', 'MessageUpdate', 'Media', 'Contact', 'Chat', 'Label', 'IsOnWhatsapp'];

const AT = '2026-01-01T12:00:00.000Z';
const NOTICES = {
  total: 2,
  lastReceivedAt: AT,
  types: { 'messages.upsert': { count: 2, lastReceivedAt: AT } },
};

const DATABASES = ['app', 'postgres'];
const ts = 'timestamp(3) with time zone';
const NEW_TABLES = {
  contact: [
    ['contact_pkey', 'contact_key'],
    { id: 'uuid', connection_id: 'uuid', seal: 'integer', number: 'text', name: 'text', created_at: ts },
  ],
  conversation: [
    ['conversation_pkey', 'conversation_contact_key', 'conversation_group_key', 'conversation_list'],
    {
      id: 'uuid', connection_id: 'uuid', seal: 'integer', kind: 'text', contact_id: 'uuid',
      group_jid: 'text', group_name: 'text', group_name_at: ts, last_at: ts,
    },
  ],
  message: [
    ['message_pkey', 'message_external_key', 'message_send_key', 'message_thread', 'message_media', 'message_expiry', 'message_quota'],
    {
      id: 'uuid', connection_id: 'uuid', conversation_id: 'uuid', seal: 'integer', external_id: 'text',
      at: ts, origin: 'text', kind: 'text', text: 'text', text_truncated: 'boolean', author_name: 'text',
      author_number: 'text', media_bytes: 'bigint', media_state: 'text', media_reason: 'text',
      image_mime: 'text', image_bytes: 'integer', image_width: 'integer', image_height: 'integer',
      send_state: 'text', send_error: 'text', send_key: 'uuid', send_key_at: ts,
    },
  ],
  image_file: [['image_file_pkey'], { message_id: 'uuid', data: 'bytea' }],
};
const INBOX_INVENTORY = [
  ...Object.entries({ retention_days: 'smallint', accepted_version: 'smallint', accepted_at: ts, collect_from: ts, seal: 'integer', erase_seal: 'integer', sealed_at: ts }).map(
    ([column, type]) => `column|public.connection.${column}|${type}`,
  ),
  ...Object.entries(NEW_TABLES).flatMap(([name, [indexes, columns]]) => [
    `relation|public.${name}|r`,
    ...indexes.map((index) => `relation|public.${index}|i`),
    ...Object.entries(columns).map(([column, type]) => `column|public.${name}.${column}|${type}`),
  ]),
];
const AGENT_TABLES = {
  ai_credential: [
    ['ai_credential_pkey'],
    { account_id: 'uuid', provider: 'text', secret: 'bytea', mask: 'text', created_at: ts },
  ],
  agent: [
    ['agent_pkey'],
    {
      connection_id: 'uuid', enabled: 'boolean', paused_reason: 'text', provider: 'text', model: 'text',
      mode: 'text', prompt: 'text', timezone: 'text', windows: 'jsonb', accepted_version: 'smallint',
      accepted_at: ts, active_from: ts, rule_version: 'integer', updated_at: ts,
    },
  ],
  contact_mark: [['contact_mark_pkey'], { connection_id: 'uuid', number: 'text', created_at: ts }],
  agent_run: [
    [
      'agent_run_pkey', 'agent_run_waiting', 'agent_run_trigger', 'agent_run_due', 'agent_run_calls',
      'agent_run_conversation_calls', 'agent_run_list',
    ],
    {
      id: 'uuid', connection_id: 'uuid', conversation_id: 'uuid', trigger_message_id: 'uuid', seal: 'integer',
      state: 'text', reason: 'text', mode: 'text', due_at: ts, call_started_at: ts,
      rule_version_at_call: 'integer', draft_text: 'text', draft_expires_at: ts, decision: 'text',
      created_at: ts, updated_at: ts,
    },
  ],
};
const AGENT_INVENTORY = Object.entries(AGENT_TABLES).flatMap(([name, [indexes, columns]]) => [
  `relation|public.${name}|r`,
  ...indexes.map((index) => `relation|public.${index}|i`),
  ...Object.entries(columns).map(([column, type]) => `column|public.${name}.${column}|${type}`),
]);
const INVENTORY = [
  'schema|public',
  'relation|public.notice|r',
  'relation|public.notice_pkey|i',
  'relation|public.schema_migration|r',
  'relation|public.schema_migration_pkey|i',
  'column|public.notice.connection_id|uuid',
  'relation|public.connection|r',
  'relation|public.connection_pkey|i',
  'relation|public.connection_account_key|i',
  'relation|public.connection_unowned_key|i',
  'relation|public.connection_link_name_key|i',
  'column|public.connection.id|uuid',
  'column|public.connection.account_id|uuid',
  'column|public.connection.link_name|text',
  'column|public.connection.link_state|text',
  'column|public.notice.type|text',
  'column|public.notice.count|bigint',
  'column|public.notice.last_received_at|timestamp(3) with time zone',
  'column|public.schema_migration.version|integer',
  'column|public.schema_migration.name|text',
  'relation|public.account|r',
  'relation|public.account_pkey|i',
  'relation|public.account_name_key|i',
  'relation|public.account_single_administrator|i',
  'relation|public.access|r',
  'relation|public.access_pkey|i',
  'relation|public.access_account_id_idx|i',
  'relation|public.login_attempt|r',
  'relation|public.login_attempt_pkey|i',
  'column|public.account.id|uuid',
  'column|public.account.name|text',
  'column|public.account.password_hash|text',
  'column|public.account.role|text',
  'column|public.account.active|boolean',
  'column|public.account.must_change_password|boolean',
  'column|public.account.created_at|timestamp(3) with time zone',
  'column|public.access.token_hash|bytea',
  'column|public.access.account_id|uuid',
  'column|public.access.created_at|timestamp(3) with time zone',
  'column|public.access.expires_at|timestamp(3) with time zone',
  'column|public.login_attempt.name_key|bytea',
  'column|public.login_attempt.failed_at|timestamp(3) with time zone[]',
  'column|public.login_attempt.pending_at|timestamp(3) with time zone[]',
  'column|public.login_attempt.locked_until|timestamp(3) with time zone',
  'column|public.login_attempt.expires_at|timestamp(3) with time zone',
  ...INBOX_INVENTORY,
  ...AGENT_INVENTORY,
  'largeobjects|0',
];
const ROWS = {
  'public.notice': 2,
  'public.schema_migration': 6,
  'public.contact': 6,
  'public.conversation': 7,
  'public.message': 8,
  'public.image_file': 1,
  'public.ai_credential': 2,
  'public.agent': 3,
  'public.contact_mark': 4,
  'public.agent_run': 9,
  'public.connection': 3,
  'invalid|public.connection.link_name': 0,
  'invalid|public.connection.link_state': 0,
  'invalid|public.connection.link': 0,
  'invalid|public.connection.account_id': 0,
  'public.account': 4,
  'public.access': 5,
  'public.login_attempt': 6,
  'invalid|public.account.name': 0,
  'invalid|public.account.password_hash': 0,
  'invalid|public.account.role': 0,
  'invalid|public.access.expires_at': 0,
  'invalid|public.login_attempt.expires_at': 0,
  'invalid|public.notice.type': 0,
  'invalid|public.notice.count': 0,
  'invalid|public.schema_migration': 0,
  'invalid|public.connection.retention_days': 0,
  'invalid|public.message.origin': 0,
  'invalid|public.message.kind': 0,
  'invalid|public.message.at': 0,
  'invalid|public.conversation.messages': 0,
  'invalid|public.contact.conversations': 0,
  'invalid|public.ai_credential.provider': 0,
  'invalid|public.ai_credential.secret': 0,
  'invalid|public.agent.provider': 0,
  'invalid|public.agent.mode': 0,
  'invalid|public.agent.paused_reason': 0,
  'invalid|public.agent_run.state': 0,
  'invalid|public.agent_run.reason': 0,
  'invalid|public.agent_run.messages': 0,
  'invalid|public.agent_run.at': 0,
  'invalid|public.contact_mark.contacts': 0,
};

/** Respostas do `psql` do appdb, pelo soquete local. */
function appdb(
  args,
  { databases = DATABASES, outside = [], inventory = INVENTORY, rows = ROWS, links = [], connections = 1 },
) {
  assert.deepEqual(args.slice(0, 7), ['compose', 'exec', '-T', 'appdb', 'psql', '-U', 'appdb_admin']);
  const database = args[args.indexOf('-d') + 1];
  const query = args.at(-1);
  if (query.includes("'link|'")) return [...links.map((name) => `link|${name}`), `connections|${connections}`].join('\n');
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
  instances = [],
} = {}) {
  return async (args) => {
    const command = args.join(' ');
    if (fail && command.includes(fail)) throw new Error('SENTINELA-erro');
    if (command.startsWith('compose exec -T appdb ')) return appdb(args, storage);
    if (command.startsWith('compose exec -T postgres psql ')) {
      const query = args.at(-1);
      if (query.includes('"Instance"')) return instances.join('\n');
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
    assert.match(text, /appdb: app\.public\.schema_migration: 6 linha/);
    assert.match(text, /appdb: app\.public\.connection: 3 linha/);
    assert.match(text, /appdb: app\.public\.account: 4 linha/);
    assert.match(text, /appdb: app\.public\.access: 5 linha/);
    assert.match(text, /appdb: app\.public\.login_attempt: 6 linha/);
    assert.match(text, /appdb: app\.public\.contact: 6 linha/);
    assert.match(text, /appdb: app\.public\.conversation: 7 linha/);
    assert.match(text, /appdb: app\.public\.message: 8 linha/);
    assert.match(text, /appdb: app\.public\.image_file: 1 linha/);
    assert.match(text, /appdb: app\.public\.ai_credential: 2 linha/);
    assert.match(text, /appdb: app\.public\.agent: 3 linha/);
    assert.match(text, /appdb: app\.public\.contact_mark: 4 linha/);
    assert.match(text, /appdb: app\.public\.agent_run: 9 linha/);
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
    ['nome de conta fora da regra', rows({ 'invalid|public.account.name': 1 }), /app\.public\.account\.name: 1/],
    ['senha fora do formato de hash', rows({ 'invalid|public.account.password_hash': 2 }), /app\.public\.account\.password_hash: 2/],
    ['papel não declarado', rows({ 'invalid|public.account.role': 1 }), /app\.public\.account\.role: 1/],
    ['acesso vencido há mais de 24 h', rows({ 'invalid|public.access.expires_at': 3 }), /app\.public\.access\.expires_at: 3 .*24 h/],
    ['controle de tentativas vencido há mais de 24 h', rows({ 'invalid|public.login_attempt.expires_at': 1 }), /app\.public\.login_attempt\.expires_at: 1 .*24 h/],
    ['tabela de contas ausente', without('relation|public.account|r'), /app\.public\.account/],
    ['índice do administrador único ausente', without('relation|public.account_single_administrator|i'), /app\.public\.account_single_administrator/],
    ['coluna a mais na conta', extra('column|public.account.email|text'), /app\.public\.account\.email/],
    ['contagem ausente', { rows: { 'public.notice': 0 } }, /sem contagem/],
    ['linha de inventário irreconhecível', extra('outra coisa'), /inventário/],
    ['tabela de conexões ausente', without('relation|public.connection|r'), /app\.public\.connection/],
    ['índice da conexão por conta ausente', without('relation|public.connection_account_key|i'), /app\.public\.connection_account_key/],
    ['índice da conexão sem dono ausente', without('relation|public.connection_unowned_key|i'), /app\.public\.connection_unowned_key/],
    ['índice do nome do vínculo ausente', without('relation|public.connection_link_name_key|i'), /app\.public\.connection_link_name_key/],
    ['aviso sem a coluna da conexão', without('column|public.notice.connection_id|uuid'), /app\.public\.notice\.connection_id/],
    ['coluna a mais na conexão', extra('column|public.connection.phone|text'), /app\.public\.connection\.phone/],
    ['nome de vínculo fora do formato', rows({ 'invalid|public.connection.link_name': 2 }), /app\.public\.connection\.link_name: 2/],
    ['situação de vínculo não declarada', rows({ 'invalid|public.connection.link_state': 1 }), /app\.public\.connection\.link_state: 1/],
    ['vínculo com nome sem situação ou o contrário', rows({ 'invalid|public.connection.link': 1 }), /app\.public\.connection\.link: 1/],
    ['tabela fora do declarado (message_body)', extra('relation|public.message_body|r'), /app\.public\.message_body/],
    ['coluna fora do declarado na mensagem', extra('column|public.message.extra|text'), /app\.public\.message\.extra/],
    ['coluna fora do declarado na conexão', extra('column|public.connection.telefone|text'), /app\.public\.connection\.telefone/],
    ['índice extra na mensagem', extra('relation|public.message_texto|i'), /app\.public\.message_texto/],
    ['coluna da mensagem com outro tipo', replaced('column|public.message.text|text', 'column|public.message.text|bytea'), /app\.public\.message\.text/],
    ['tabela de mensagens ausente', without('relation|public.message|r'), /app\.public\.message/],
    ['tabela de imagens ausente', without('relation|public.image_file|r'), /app\.public\.image_file/],
    ['índice da mensagem ausente', without('relation|public.message_expiry|i'), /app\.public\.message_expiry/],
    ['origem da mensagem inválida', rows({ 'invalid|public.message.origin': 2 }), /app\.public\.message\.origin: 2/],
    ['tipo da mensagem inválido', rows({ 'invalid|public.message.kind': 1 }), /app\.public\.message\.kind: 1/],
    ['retenção fora de 1 a 180', rows({ 'invalid|public.connection.retention_days': 1 }), /app\.public\.connection\.retention_days: 1/],
    ['mensagem mais antiga que o prazo mais 1 hora', rows({ 'invalid|public.message.at': 3 }), /app\.public\.message\.at: 3 .*prazo/],
    ['conversa sem mensagem', rows({ 'invalid|public.conversation.messages': 1 }), /app\.public\.conversation\.messages: 1 .*sem mensagem/],
    ['contato sem conversa', rows({ 'invalid|public.contact.conversations': 1 }), /app\.public\.contact\.conversations: 1 .*sem conversa/],
    ['contagem de mensagens ausente', { rows: Object.fromEntries(Object.entries(ROWS).filter(([key]) => key !== 'public.message')) }, /app\.public\.message: sem contagem/],
    ['tabela do agente fora do declarado', extra('relation|public.agent_memory|r'), /app\.public\.agent_memory/],
    ['coluna de agente fora do declarado', extra('column|public.agent.contexto|text'), /app\.public\.agent\.contexto/],
    ['coluna de token em claro na credencial', extra('column|public.ai_credential.token|text'), /app\.public\.ai_credential\.token/],
    ['segredo da credencial com outro tipo', replaced('column|public.ai_credential.secret|bytea', 'column|public.ai_credential.secret|text'), /app\.public\.ai_credential\.secret/],
    ['coluna da execução ausente', without('column|public.agent_run.draft_text|text'), /app\.public\.agent_run\.draft_text/],
    ['índice da execução ausente', without('relation|public.agent_run_waiting|i'), /app\.public\.agent_run_waiting/],
    ['índice extra na execução', extra('relation|public.agent_run_texto|i'), /app\.public\.agent_run_texto/],
    ['tabela de marcas ausente', without('relation|public.contact_mark|r'), /app\.public\.contact_mark/],
    ['estado da execução inválido', rows({ 'invalid|public.agent_run.state': 1 }), /app\.public\.agent_run\.state: 1/],
    ['motivo da execução inválido', rows({ 'invalid|public.agent_run.reason': 2 }), /app\.public\.agent_run\.reason: 2/],
    ['execução sem mensagem', rows({ 'invalid|public.agent_run.messages': 1 }), /app\.public\.agent_run\.messages: 1 .*sem mensagem/],
    ['execução vencida há mais de 1 hora da retenção', rows({ 'invalid|public.agent_run.at': 1 }), /app\.public\.agent_run\.at: 1 .*prazo/],
    ['marca sem contato do número', rows({ 'invalid|public.contact_mark.contacts': 1 }), /app\.public\.contact_mark\.contacts: 1 .*sem contato/],
    ['segredo com texto de sentinela', rows({ 'invalid|public.ai_credential.secret': 1 }), /app\.public\.ai_credential\.secret: 1 .*claro/],
    ['provedor da credencial inválido', rows({ 'invalid|public.ai_credential.provider': 1 }), /app\.public\.ai_credential\.provider: 1/],
    ['provedor do agente inválido', rows({ 'invalid|public.agent.provider': 1 }), /app\.public\.agent\.provider: 1/],
    ['modo do agente inválido', rows({ 'invalid|public.agent.mode': 1 }), /app\.public\.agent\.mode: 1/],
    ['motivo de pausa inválido', rows({ 'invalid|public.agent.paused_reason': 1 }), /app\.public\.agent\.paused_reason: 1/],
    ['contagem de execuções ausente', { rows: Object.fromEntries(Object.entries(ROWS).filter(([key]) => key !== 'public.agent_run')) }, /app\.public\.agent_run: sem contagem/],
    ['mais de uma conexão sem dono', rows({ 'invalid|public.connection.account_id': 1 }), /app\.public\.connection\.account_id: 1/],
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

  it('consulta o formato das contas e o vencimento há mais de 24 h', async () => {
    const queries = [];
    const base = environment();
    await runCheckRetention({
      exec: async (args) => {
        if (args.includes('appdb')) queries.push(args.at(-1));
        return base(args);
      },
      log: () => {},
    });
    const values = queries.find((query) => query.includes('FROM public.account'));
    assert.ok(values.includes("name !~ '^[A-Za-z0-9._-]{3,32}$'"));
    assert.match(values, /password_hash !~ '\^scrypt/);
    assert.match(values, /role NOT IN \('administrator', 'common'\)/);
    for (const table of ['access', 'login_attempt']) {
      assert.ok(
        values.includes(`FROM public.${table}\n    WHERE expires_at < now() - interval '24 hours'`),
        table,
      );
    }
  });

  it('consulta o formato do vínculo, o par nulo e a conexão sem dono', async () => {
    const queries = [];
    const base = environment();
    await runCheckRetention({
      exec: async (args) => {
        if (args.includes('appdb')) queries.push(args.at(-1));
        return base(args);
      },
      log: () => {},
    });
    const values = queries.find((query) => query.includes('link_name !~'));
    assert.ok(values.includes("link_name !~ '^(operator|wa-[0-9a-f]{32})$'"));
    assert.match(values, /link_state NOT IN \('creating', 'linked', 'ending'\)/);
    assert.match(values, /\(link_name IS NULL\) <> \(link_state IS NULL\)/);
    assert.match(values, /GREATEST\(count\(\*\) - 1, 0\) FROM public\.connection\s+WHERE account_id IS NULL/);
  });

  it('versão de etapa desconhecida → reprova (a etapa 7 não está declarada)', async () => {
    const { code, text } = await run({ storage: { rows: { ...ROWS, 'invalid|public.schema_migration': 1 } } });
    assert.equal(code, 1, text);
    assert.match(text, /app\.public\.schema_migration: 1/);
  });

  it('consulta o prazo da conexão mais 1 hora, conversa sem mensagem e contato sem conversa', async () => {
    const queries = [];
    const base = environment();
    await runCheckRetention({
      exec: async (args) => {
        if (args.includes('appdb')) queries.push(args.at(-1));
        return base(args);
      },
      log: () => {},
    });
    const values = queries.find((query) => query.includes('public.message'));
    assert.match(values, /m\.at < now\(\) - c\.retention_days \* interval '1 day' - interval '1 hour'/);
    assert.match(values, /retention_days NOT BETWEEN 1 AND 180/);
    assert.match(values, /origin NOT IN \('received', 'phone', 'platform', 'agent'\)/);
    assert.match(values, /state NOT IN \('waiting', 'calling', 'draft', 'dispatching', 'sent', 'failed', 'ignored', 'cancelled', 'rejected', 'expired', 'obsolete'\)/);
    assert.match(values, /r\.created_at < now\(\) - c\.retention_days \* interval '1 day' - interval '1 hour'/);
    assert.match(values, /NOT EXISTS \(SELECT 1 FROM public\.contact t WHERE t\.connection_id = k\.connection_id AND t\.number = k\.number\)/);
    assert.match(values, /position\(convert_to\('SENTINELA', 'UTF8'\) IN secret\) > 0/);
    assert.match(values, /kind NOT IN \('text', 'image', 'audio', 'video', 'document', 'sticker', 'location', 'contact', 'unsupported'\)/);
    assert.match(values, /NOT EXISTS \(SELECT 1 FROM public\.message/);
    assert.match(values, /NOT EXISTS \(SELECT 1 FROM public\.conversation/);
    for (const select of values.split(/UNION ALL/i)) assert.match(select, /count\(\*\)/i);
  });

  it('funções puras: inventoryProblems e rowProblems', () => {
    assert.deepEqual(inventoryProblems(INVENTORY), []);
    assert.deepEqual(inventoryProblems([...INVENTORY, 'relation|public.message_body|r']), [
      'app.public.message_body: relação não declarado',
    ]);
    const lines = (rows) => Object.entries(rows).map(([key, value]) => `${key}|${value}`);
    assert.deepEqual(rowProblems(lines(ROWS)), []);
    assert.deepEqual(rowProblems(lines({ ...ROWS, 'invalid|public.message.at': 1 })), [
      'app.public.message.at: 1 linha(s) com horário além do prazo da conexão mais 1 hora',
    ]);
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

describe('check:retention nas instâncias da integração (O10, FR-016)', () => {
  const NAME = (digit) => `wa-${digit.repeat(32)}`;
  const linked = { instances: [NAME('a'), NAME('b')], storage: { links: [NAME('a'), NAME('b')] } };

  it('todas com vínculo → 0, informando contagem sem resíduo', async () => {
    const { code, text } = await run(linked);
    assert.equal(code, 0, text);
    assert.match(text, /Instance: 2 instância\(s\), 0 sem vínculo/);
  });

  it('sem nenhuma instância → 0', async () => {
    assert.equal((await run()).code, 0);
  });

  it('instância sem vínculo é resíduo: informa a contagem e não reprova', async () => {
    const { code, text } = await run({
      instances: [NAME('a'), NAME('c'), 'operator'],
      storage: { links: [NAME('a')], connections: 1 },
    });
    assert.equal(code, 0, text);
    assert.match(text, /Instance: 3 instância\(s\), 2 sem vínculo/);
    assert.doesNotMatch(text, /wa-|operator/);
  });

  it('operator com a tabela de conexões vazia não é resíduo', async () => {
    const { text } = await run({ instances: ['operator'], storage: { connections: 0 } });
    assert.match(text, /1 instância\(s\), 0 sem vínculo/);
  });

  for (const name of ['SENTINELA-pessoa', '5511999990000', 'wa-curto', `WA-${'a'.repeat(32)}`, `${NAME('a')}x`]) {
    it(`nome fora do formato (${name.length} caracteres) → reprova sem imprimir o nome`, async () => {
      const { code, text } = await run({ instances: [NAME('a'), name], storage: { links: [NAME('a')] } });
      assert.equal(code, 1);
      assert.match(text, /Instance: 1 instância\(s\) com nome fora do formato/);
      assert.ok(!text.includes(name.slice(0, 8)) || name.startsWith('wa-') || name.startsWith('WA-'));
    });
  }

  it('sem contagem de conexões → não aprova', async () => {
    const { code } = await run({ instances: [], fail: "'link|'" });
    assert.equal(code, 1);
  });
});
