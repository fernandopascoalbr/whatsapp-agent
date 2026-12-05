// Confere a retenção mínima (FR-027): tabelas da Evolution que devem ficar vazias e o formato de
// notices.json (data-model). Imprime somente contagens.
import { execFile } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const TABLES = ['Message', 'MessageUpdate', 'Media', 'Contact', 'Chat', 'Label', 'IsOnWhatsapp'];
const TYPES = ['messages.upsert', 'connection.update', 'other'];
const NOTICES = '/data/notices.json';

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
    log('check:retention: não foi possível ler o armazenamento do backend.');
    failed = true;
  }

  log(`check:retention: ${failed ? 'reprovado' : 'ok'}`);
  return failed ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  process.exitCode = await runCheckRetention();
}
