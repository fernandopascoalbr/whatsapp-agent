// Confere a retenção mínima: tabelas da Evolution que devem ficar vazias, o formato do notices.json
// preservado e, no armazenamento da aplicação, nada além do declarado nos data-models da 002 à 006
// (incluindo conteúdo vencido, conversa sem mensagem e contato sem conversa).
// Imprime somente locais e contagens, nunca valores.
import { execFile } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const TABLES = ['Message', 'MessageUpdate', 'Media', 'Contact', 'Chat', 'Label', 'IsOnWhatsapp'];
const TYPES = ['messages.upsert', 'connection.update', 'other'];
const NOTICES = '/data/notices.json';

/** Etapas de apps/backend/src/storage/migrations/; um teste compara as duas listas. */
export const MIGRATIONS = [
  [1, 'create-notice'],
  [2, 'import-legacy-notices'],
  [3, 'create-accounts'],
  [4, 'create-connection'],
  [5, 'create-inbox'],
  [6, 'create-agent'],
];

const ROLES = ['administrator', 'common'];
/** Nome de instância aleatório ou o preservado: nada que identifique pessoa ou número. */
const LINK_FORMAT = '^(operator|wa-[0-9a-f]{32})$';
const LINK_STATES = ['creating', 'linked', 'ending'];
/** Origens declaradas; `agent` chegou com a 006. */
const ORIGINS = ['received', 'phone', 'platform', 'agent'];
const PROVIDERS = ['anthropic', 'openai'];
const AGENT_MODES = ['approval', 'automatic'];
const PAUSED_REASONS = ['auth', 'token_unreadable'];
const RUN_STATES = ['waiting', 'calling', 'draft', 'dispatching', 'sent', 'failed', 'ignored', 'cancelled', 'rejected', 'expired', 'obsolete'];
const RUN_REASONS = [
  'group', 'manual', 'off', 'paused', 'no_accept', 'no_token', 'account_disabled', 'not_linked', 'sealed',
  'out_of_window', 'before_activation', 'not_text', 'owner_replied', 'limit', 'stale', 'rule_changed', 'empty',
  'too_long', 'auth', 'quota', 'timeout', 'unavailable', 'invalid_response', 'interrupted', 'send_failed',
  'replaced', 'user',
];
/** Texto que nenhum segredo cifrado pode conter: os testes usam sentinelas com esse prefixo. */
const CLEAR_TEXT = 'SENTINELA';
const KINDS = ['text', 'image', 'audio', 'video', 'document', 'sticker', 'location', 'contact', 'unsupported'];
const NAME_FORMAT = '^[A-Za-z0-9._-]{3,32}$';
/** `scrypt$N$r$p$sal$hash`: nada que não seja esse formato cabe na coluna da senha. */
const HASH_FORMAT = '^scrypt([$][0-9]+){3}[$][A-Za-z0-9_-]{22}[$][A-Za-z0-9_-]{43}$';
/** Acessos e controles de tentativas sem efeito são descartados em até 24 h (FR-020 da 003). */
const EXPIRED = "expires_at < now() - interval '24 hours'";

const instant = 'timestamp(3) with time zone';
const table = (name, indexes, columns) => [
  `relation|public.${name}|r`,
  ...indexes.map((index) => `relation|public.${index}|i`),
  ...Object.entries(columns).map(([column, type]) => `column|public.${name}.${column}|${type}`),
];

const DATABASES = ['app', 'postgres'];
/** Tudo o que pode existir no banco `app`, como o inventário o descreve. */
const DECLARED = [
  'schema|public',
  ...table('notice', ['notice_pkey'], {
    type: 'text',
    count: 'bigint',
    last_received_at: instant,
    connection_id: 'uuid',
  }),
  ...table(
    'connection',
    ['connection_pkey', 'connection_account_key', 'connection_unowned_key', 'connection_link_name_key'],
    {
      id: 'uuid',
      account_id: 'uuid',
      link_name: 'text',
      link_state: 'text',
      retention_days: 'smallint',
      accepted_version: 'smallint',
      accepted_at: instant,
      collect_from: instant,
      seal: 'integer',
      erase_seal: 'integer',
      sealed_at: instant,
    },
  ),
  ...table('contact', ['contact_pkey', 'contact_key'], {
    id: 'uuid',
    connection_id: 'uuid',
    seal: 'integer',
    number: 'text',
    name: 'text',
    created_at: instant,
  }),
  ...table(
    'conversation',
    ['conversation_pkey', 'conversation_contact_key', 'conversation_group_key', 'conversation_list'],
    {
      id: 'uuid',
      connection_id: 'uuid',
      seal: 'integer',
      kind: 'text',
      contact_id: 'uuid',
      group_jid: 'text',
      group_name: 'text',
      group_name_at: instant,
      last_at: instant,
    },
  ),
  ...table(
    'message',
    [
      'message_pkey',
      'message_external_key',
      'message_send_key',
      'message_thread',
      'message_media',
      'message_expiry',
      'message_quota',
    ],
    {
      id: 'uuid',
      connection_id: 'uuid',
      conversation_id: 'uuid',
      seal: 'integer',
      external_id: 'text',
      at: instant,
      origin: 'text',
      kind: 'text',
      text: 'text',
      text_truncated: 'boolean',
      author_name: 'text',
      author_number: 'text',
      media_bytes: 'bigint',
      media_state: 'text',
      media_reason: 'text',
      image_mime: 'text',
      image_bytes: 'integer',
      image_width: 'integer',
      image_height: 'integer',
      send_state: 'text',
      send_error: 'text',
      send_key: 'uuid',
      send_key_at: instant,
    },
  ),
  ...table('image_file', ['image_file_pkey'], { message_id: 'uuid', data: 'bytea' }),
  ...table('ai_credential', ['ai_credential_pkey'], {
    account_id: 'uuid',
    provider: 'text',
    secret: 'bytea',
    mask: 'text',
    created_at: instant,
  }),
  ...table('agent', ['agent_pkey'], {
    connection_id: 'uuid',
    enabled: 'boolean',
    paused_reason: 'text',
    provider: 'text',
    model: 'text',
    mode: 'text',
    prompt: 'text',
    timezone: 'text',
    windows: 'jsonb',
    accepted_version: 'smallint',
    accepted_at: instant,
    active_from: instant,
    rule_version: 'integer',
    updated_at: instant,
  }),
  ...table('contact_mark', ['contact_mark_pkey'], {
    connection_id: 'uuid',
    number: 'text',
    created_at: instant,
  }),
  ...table(
    'agent_run',
    [
      'agent_run_pkey',
      'agent_run_waiting',
      'agent_run_trigger',
      'agent_run_due',
      'agent_run_calls',
      'agent_run_conversation_calls',
      'agent_run_list',
    ],
    {
      id: 'uuid',
      connection_id: 'uuid',
      conversation_id: 'uuid',
      trigger_message_id: 'uuid',
      seal: 'integer',
      state: 'text',
      reason: 'text',
      mode: 'text',
      due_at: instant,
      call_started_at: instant,
      rule_version_at_call: 'integer',
      draft_text: 'text',
      draft_expires_at: instant,
      decision: 'text',
      created_at: instant,
      updated_at: instant,
    },
  ),
  ...table('schema_migration', ['schema_migration_pkey'], { version: 'integer', name: 'text' }),
  ...table('account', ['account_pkey', 'account_name_key', 'account_single_administrator'], {
    id: 'uuid',
    name: 'text',
    password_hash: 'text',
    role: 'text',
    active: 'boolean',
    must_change_password: 'boolean',
    created_at: instant,
  }),
  ...table('access', ['access_pkey', 'access_account_id_idx'], {
    token_hash: 'bytea',
    account_id: 'uuid',
    created_at: instant,
    expires_at: instant,
  }),
  ...table('login_attempt', ['login_attempt_pkey'], {
    name_key: 'bytea',
    failed_at: `${instant}[]`,
    pending_at: `${instant}[]`,
    locked_until: instant,
    expires_at: instant,
  }),
];

/** Schemas que não são do próprio PostgreSQL. */
const OWN_SCHEMA = "n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'";

const DATABASES_QUERY = 'SELECT datname FROM pg_database WHERE NOT datistemplate ORDER BY 1';

const OUTSIDE_QUERY = `SELECT n.nspname || '.' || c.relname FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace WHERE ${OWN_SCHEMA}`;

export const INVENTORY_QUERY = `SELECT 'schema|' || n.nspname FROM pg_namespace n WHERE ${OWN_SCHEMA}
  UNION ALL SELECT 'relation|' || n.nspname || '.' || c.relname || '|' || c.relkind::text
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE ${OWN_SCHEMA}
  UNION ALL SELECT 'column|' || n.nspname || '.' || c.relname || '.' || a.attname || '|'
      || format_type(a.atttypid, a.atttypmod)
    FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE ${OWN_SCHEMA} AND c.relkind IN ('r', 'p', 'v', 'm', 'f') AND a.attnum > 0
      AND NOT a.attisdropped
  UNION ALL SELECT 'function|' || n.nspname || '.' || p.proname
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE ${OWN_SCHEMA}
  UNION ALL SELECT 'largeobjects|' || count(*) FROM pg_largeobject_metadata`;

const quoted = (value) => `'${value}'`;
const KNOWN_STEPS = MIGRATIONS.map(([version, name]) => `(${version}, ${quoted(name)})`).join(', ');

/** Cada linha é um local e uma contagem; os valores não saem do banco. */
export const ROWS_QUERY = `SELECT 'public.notice|' || count(*) FROM public.notice
  UNION ALL SELECT 'public.schema_migration|' || count(*) FROM public.schema_migration
  UNION ALL SELECT 'public.account|' || count(*) FROM public.account
  UNION ALL SELECT 'public.access|' || count(*) FROM public.access
  UNION ALL SELECT 'public.login_attempt|' || count(*) FROM public.login_attempt
  UNION ALL SELECT 'public.connection|' || count(*) FROM public.connection
  UNION ALL SELECT 'public.contact|' || count(*) FROM public.contact
  UNION ALL SELECT 'public.conversation|' || count(*) FROM public.conversation
  UNION ALL SELECT 'public.message|' || count(*) FROM public.message
  UNION ALL SELECT 'public.image_file|' || count(*) FROM public.image_file
  UNION ALL SELECT 'public.ai_credential|' || count(*) FROM public.ai_credential
  UNION ALL SELECT 'public.agent|' || count(*) FROM public.agent
  UNION ALL SELECT 'public.contact_mark|' || count(*) FROM public.contact_mark
  UNION ALL SELECT 'public.agent_run|' || count(*) FROM public.agent_run
  UNION ALL SELECT 'invalid|public.ai_credential.provider|' || count(*) FROM public.ai_credential
    WHERE provider NOT IN (${PROVIDERS.map(quoted).join(', ')})
  UNION ALL SELECT 'invalid|public.ai_credential.secret|' || count(*) FROM public.ai_credential
    WHERE position(convert_to(${quoted(CLEAR_TEXT)}, 'UTF8') IN secret) > 0
  UNION ALL SELECT 'invalid|public.agent.provider|' || count(*) FROM public.agent
    WHERE provider NOT IN (${PROVIDERS.map(quoted).join(', ')})
  UNION ALL SELECT 'invalid|public.agent.mode|' || count(*) FROM public.agent
    WHERE mode NOT IN (${AGENT_MODES.map(quoted).join(', ')})
  UNION ALL SELECT 'invalid|public.agent.paused_reason|' || count(*) FROM public.agent
    WHERE paused_reason NOT IN (${PAUSED_REASONS.map(quoted).join(', ')})
  UNION ALL SELECT 'invalid|public.agent_run.state|' || count(*) FROM public.agent_run
    WHERE state NOT IN (${RUN_STATES.map(quoted).join(', ')})
  UNION ALL SELECT 'invalid|public.agent_run.reason|' || count(*) FROM public.agent_run
    WHERE reason NOT IN (${RUN_REASONS.map(quoted).join(', ')})
  UNION ALL SELECT 'invalid|public.agent_run.messages|' || count(*) FROM public.agent_run r
    WHERE NOT EXISTS (SELECT 1 FROM public.message m WHERE m.id = r.trigger_message_id)
  UNION ALL SELECT 'invalid|public.agent_run.at|' || count(*) FROM public.agent_run r
    JOIN public.connection c ON c.id = r.connection_id
    WHERE r.created_at < now() - c.retention_days * interval '1 day' - interval '1 hour'
  UNION ALL SELECT 'invalid|public.contact_mark.contacts|' || count(*) FROM public.contact_mark k
    WHERE NOT EXISTS (SELECT 1 FROM public.contact t WHERE t.connection_id = k.connection_id AND t.number = k.number)
  UNION ALL SELECT 'invalid|public.connection.retention_days|' || count(*) FROM public.connection
    WHERE retention_days NOT BETWEEN 1 AND 180
  UNION ALL SELECT 'invalid|public.message.origin|' || count(*) FROM public.message
    WHERE origin NOT IN (${ORIGINS.map(quoted).join(', ')})
  UNION ALL SELECT 'invalid|public.message.kind|' || count(*) FROM public.message
    WHERE kind NOT IN (${KINDS.map(quoted).join(', ')})
  UNION ALL SELECT 'invalid|public.message.at|' || count(*) FROM public.message m
    JOIN public.connection c ON c.id = m.connection_id
    WHERE m.at < now() - c.retention_days * interval '1 day' - interval '1 hour'
  UNION ALL SELECT 'invalid|public.conversation.messages|' || count(*) FROM public.conversation v
    WHERE NOT EXISTS (SELECT 1 FROM public.message m WHERE m.conversation_id = v.id)
  UNION ALL SELECT 'invalid|public.contact.conversations|' || count(*) FROM public.contact t
    WHERE NOT EXISTS (SELECT 1 FROM public.conversation v WHERE v.contact_id = t.id)
  UNION ALL SELECT 'invalid|public.connection.link_name|' || count(*) FROM public.connection
    WHERE link_name !~ ${quoted(LINK_FORMAT)}
  UNION ALL SELECT 'invalid|public.connection.link_state|' || count(*) FROM public.connection
    WHERE link_state NOT IN (${LINK_STATES.map(quoted).join(', ')})
  UNION ALL SELECT 'invalid|public.connection.link|' || count(*) FROM public.connection
    WHERE (link_name IS NULL) <> (link_state IS NULL)
  UNION ALL SELECT 'invalid|public.connection.account_id|' || GREATEST(count(*) - 1, 0) FROM public.connection
    WHERE account_id IS NULL
  UNION ALL SELECT 'invalid|public.account.name|' || count(*) FROM public.account
    WHERE name !~ ${quoted(NAME_FORMAT)}
  UNION ALL SELECT 'invalid|public.account.password_hash|' || count(*) FROM public.account
    WHERE password_hash !~ ${quoted(HASH_FORMAT)}
  UNION ALL SELECT 'invalid|public.account.role|' || count(*) FROM public.account
    WHERE role NOT IN (${ROLES.map(quoted).join(', ')})
  UNION ALL SELECT 'invalid|public.access.expires_at|' || count(*) FROM public.access
    WHERE ${EXPIRED}
  UNION ALL SELECT 'invalid|public.login_attempt.expires_at|' || count(*) FROM public.login_attempt
    WHERE ${EXPIRED}
  UNION ALL SELECT 'invalid|public.notice.type|' || count(*) FROM public.notice
    WHERE type NOT IN (${TYPES.map(quoted).join(', ')})
  UNION ALL SELECT 'invalid|public.notice.count|' || count(*) FROM public.notice
    WHERE count < 0
  UNION ALL SELECT 'invalid|public.schema_migration|' || count(*) FROM public.schema_migration
    WHERE (version, name) NOT IN (${KNOWN_STEPS})`;

const COUNTED = [
  'public.notice',
  'public.schema_migration',
  'public.account',
  'public.access',
  'public.login_attempt',
  'public.connection',
  'public.contact',
  'public.conversation',
  'public.message',
  'public.image_file',
  'public.ai_credential',
  'public.agent',
  'public.contact_mark',
  'public.agent_run',
];
const INVALID = 'com valor não declarado';
const OVERDUE = 'vencida(s) há mais de 24 h';
const VALIDATED = {
  'public.notice.type': INVALID,
  'public.notice.count': INVALID,
  'public.schema_migration': INVALID,
  'public.account.name': INVALID,
  'public.account.password_hash': INVALID,
  'public.account.role': INVALID,
  'public.access.expires_at': OVERDUE,
  'public.login_attempt.expires_at': OVERDUE,
  'public.connection.link_name': INVALID,
  'public.connection.link_state': INVALID,
  'public.connection.link': INVALID,
  'public.connection.retention_days': INVALID,
  'public.message.origin': INVALID,
  'public.message.kind': INVALID,
  'public.message.at': 'com horário além do prazo da conexão mais 1 hora',
  'public.conversation.messages': 'sem mensagem',
  'public.contact.conversations': 'sem conversa',
  'public.connection.account_id': 'sem dono além da primeira',
  'public.ai_credential.provider': INVALID,
  'public.ai_credential.secret': 'com texto em claro',
  'public.agent.provider': INVALID,
  'public.agent.mode': INVALID,
  'public.agent.paused_reason': INVALID,
  'public.agent_run.state': INVALID,
  'public.agent_run.reason': INVALID,
  'public.agent_run.messages': 'sem mensagem',
  'public.agent_run.at': 'com horário além do prazo da conexão mais 1 hora',
  'public.contact_mark.contacts': 'sem contato do número',
};

/** Instâncias da integração; os nomes ficam em memória e nunca são impressos. */
const INSTANCES_QUERY = 'SELECT name FROM "Instance"';
const LINKS_QUERY = `SELECT 'link|' || link_name FROM public.connection WHERE link_name IS NOT NULL
  UNION ALL SELECT 'connections|' || count(*) FROM public.connection`;
const LINK_NAME = new RegExp(LINK_FORMAT);

const QUERY = TABLES.map((table) => `select '${table}', count(*) from "${table}"`).join(
  ' union all ',
);

const isCount = (value) => Number.isSafeInteger(value) && value >= 0;
const isInstant = (value) =>
  typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value);
const hasKeys = (value, keys) =>
  typeof value === 'object' &&
  value !== null &&
  !Array.isArray(value) &&
  Object.keys(value).sort().join() === [...keys].sort().join();

export function findNoticesProblems(content) {
  let data;
  try {
    data = JSON.parse(content);
  } catch {
    return ['não é JSON'];
  }
  if (!hasKeys(data, ['total', 'lastReceivedAt', 'types'])) return ['campos fora do formato'];
  const problems = [];
  if (!isCount(data.total)) problems.push('total não é contagem');
  if (data.lastReceivedAt !== null && !isInstant(data.lastReceivedAt)) {
    problems.push('lastReceivedAt não é instante');
  }
  if (typeof data.types !== 'object' || data.types === null) return [...problems, 'types inválido'];
  let sum = 0;
  for (const [type, entry] of Object.entries(data.types)) {
    if (!TYPES.includes(type)) problems.push('tipo fora do conjunto fechado');
    if (!hasKeys(entry, ['count', 'lastReceivedAt'])) {
      problems.push('entrada de tipo fora do formato');
    } else if (!isCount(entry.count) || !isInstant(entry.lastReceivedAt)) {
      problems.push('entrada de tipo com valor inválido');
    } else {
      sum += entry.count;
    }
  }
  if (problems.length === 0 && sum !== data.total) problems.push('total diferente da soma');
  return problems;
}

async function compose(args) {
  const { stdout } = await promisify(execFile)('docker', args, { cwd: ROOT });
  return stdout;
}

/** `app.local` de uma linha do inventário. */
const place = (line) => {
  const [kind, name] = line.split('|');
  return kind === 'largeobjects' ? 'app' : `app.${name}`;
};

const LABELS = { schema: 'schema', relation: 'relação', column: 'coluna ou tipo', function: 'função' };

/** Diferenças entre o inventário do banco `app` e o declarado. */
export function inventoryProblems(lines) {
  const problems = [];
  let largeObjects;
  for (const line of lines) {
    const [kind, value] = line.split('|');
    if (kind === 'largeobjects') largeObjects = value;
    else if (!Object.hasOwn(LABELS, kind)) problems.push('app: linha de inventário não reconhecida');
    else if (!DECLARED.includes(line)) problems.push(`${place(line)}: ${LABELS[kind]} não declarado`);
  }
  for (const line of DECLARED) {
    if (!lines.includes(line)) problems.push(`${place(line)}: declarado e ausente ou diferente`);
  }
  if (largeObjects !== '0') problems.push(`app: objetos grandes: ${Number(largeObjects) || '?'}`);
  return problems;
}

/** Linhas `chave|contagem` da consulta de valores, em um mapa. */
function parseRows(lines) {
  return new Map(
    lines.map((line) => {
      const cut = line.lastIndexOf('|');
      return [line.slice(0, cut), line.slice(cut + 1)];
    }),
  );
}
const countOf = (counts, key) =>
  /^\d+$/.test(counts.get(key) ?? '') ? Number(counts.get(key)) : undefined;

/** Contagens ausentes e valores fora do declarado, a partir da saída de `ROWS_QUERY`. */
export function rowProblems(lines) {
  const counts = parseRows(lines);
  const problems = [];
  for (const table of COUNTED) {
    if (countOf(counts, table) === undefined) problems.push(`app.${table}: sem contagem`);
  }
  for (const [column, reason] of Object.entries(VALIDATED)) {
    const invalid = countOf(counts, `invalid|${column}`);
    if (invalid === undefined) problems.push(`app.${column}: sem contagem`);
    else if (invalid > 0) problems.push(`app.${column}: ${invalid} linha(s) ${reason}`);
  }
  return problems;
}

/** Uso administrativo documentado: `psql` pelo soquete local, dentro do appdb. */
async function checkStorage(run, log) {
  const query = async (database, sql) => {
    const output = await run(
      'appdb',
      ...['psql', '-U', 'appdb_admin', '-d', database, '-v', 'ON_ERROR_STOP=1', '-tAc', sql],
    );
    return output.split('\n').map((line) => line.trim()).filter(Boolean);
  };
  const problems = [];

  const databases = await query('postgres', DATABASES_QUERY);
  for (const name of databases.filter((item) => !DATABASES.includes(item))) {
    problems.push(`banco ${name}: não declarado`);
  }
  for (const name of DATABASES.filter((item) => !databases.includes(item))) {
    problems.push(`banco ${name}: ausente`);
  }
  for (const relation of await query('postgres', OUTSIDE_QUERY)) {
    problems.push(`postgres.${relation}: relação não declarada`);
  }
  problems.push(...inventoryProblems(await query('app', INVENTORY_QUERY)));

  const rowLines = await query('app', ROWS_QUERY);
  const counts = parseRows(rowLines);
  for (const table of COUNTED) {
    const rows = countOf(counts, table);
    if (rows !== undefined) log(`check:retention: appdb: app.${table}: ${rows} linha(s)`);
  }
  problems.push(...rowProblems(rowLines));

  for (const problem of problems) log(`check:retention: appdb: ${problem}`);
  return problems.length === 0;
}

/**
 * Instância com nome fora do formato da plataforma reprova (nada de pessoa ou número no nome). Sem
 * vínculo é resíduo, que a conferência periódica remove: só informa a contagem. `operator` com a
 * tabela de conexões vazia é a sessão preservada, não resíduo.
 */
export function findInstanceProblems(instances, links, connections) {
  const names = instances.map((name) => name.trim()).filter(Boolean);
  const invalid = names.filter((name) => !LINK_NAME.test(name)).length;
  const linked = new Set(links);
  const residue = names.filter(
    (name) =>
      LINK_NAME.test(name) && !linked.has(name) && !(name === 'operator' && connections === 0),
  ).length;
  return { total: names.length, invalid, residue };
}

async function checkInstances(run, log) {
  const output = await run(
    'postgres',
    ...['psql', '-U', 'evolution', '-d', 'evolution', '-v', 'ON_ERROR_STOP=1', '-tAc', INSTANCES_QUERY],
  );
  const stored = await run(
    'appdb',
    ...['psql', '-U', 'appdb_admin', '-d', 'app', '-v', 'ON_ERROR_STOP=1', '-tAc', LINKS_QUERY],
  );
  const lines = stored.split('\n').map((line) => line.trim()).filter(Boolean);
  const connections = Number(lines.find((line) => line.startsWith('connections|'))?.slice(12));
  if (!Number.isSafeInteger(connections)) throw new Error('sem contagem');
  const links = lines.filter((line) => line.startsWith('link|')).map((line) => line.slice(5));
  const { total, invalid, residue } = findInstanceProblems(output.split('\n'), links, connections);
  log(`check:retention: Instance: ${total} instância(s), ${residue} sem vínculo (resíduo)`);
  if (invalid > 0) log(`check:retention: Instance: ${invalid} instância(s) com nome fora do formato`);
  return invalid === 0;
}

export async function runCheckRetention({ exec = compose, log = console.log } = {}) {
  let failed = false;
  const run = async (...args) => String(await exec(['compose', 'exec', '-T', ...args]));

  try {
    const output = await run(
      'postgres',
      ...['psql', '-U', 'evolution', '-d', 'evolution', '-v', 'ON_ERROR_STOP=1', '-tAc', QUERY],
    );
    const counts = new Map(output.split('\n').map((line) => line.trim().split('|')));
    for (const table of TABLES) {
      const value = counts.get(table);
      const count = /^\d+$/.test(value ?? '') ? Number(value) : undefined;
      failed ||= count !== 0;
      log(`check:retention: ${table}: ${count ?? 'sem contagem'}`);
    }
  } catch {
    log('check:retention: não foi possível consultar o banco; o ambiente está no ar?');
    failed = true;
  }

  try {
    failed = !(await checkInstances(run, log)) || failed;
  } catch {
    log('check:retention: não foi possível conferir as instâncias da integração.');
    failed = true;
  }

  try {
    failed = !(await checkStorage(run, log)) || failed;
  } catch {
    log('check:retention: não foi possível consultar o armazenamento da aplicação.');
    failed = true;
  }

  try {
    const present = await run('backend', 'find', '/data', '-maxdepth', '1', '-name', 'notices.json');
    if (present.trim() === '') {
      log('check:retention: notices.json: ausente (nenhum aviso)');
    } else {
      const content = await run('backend', 'cat', NOTICES);
      const problems = findNoticesProblems(content);
      failed ||= problems.length > 0;
      if (problems.length === 0) {
        const { total, types } = JSON.parse(content);
        log(`check:retention: notices.json: conforme, total=${total} tipos=${Object.keys(types).length}`);
      }
      for (const problem of problems) log(`check:retention: notices.json: ${problem}`);
    }
  } catch {
    log('check:retention: não foi possível ler o volume do backend.');
    failed = true;
  }

  log(`check:retention: ${failed ? 'reprovado' : 'ok'}`);
  return failed ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  process.exitCode = await runCheckRetention();
}
