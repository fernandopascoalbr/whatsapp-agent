// Leitura do registro de avisos da 001 (/data/notices.json). O arquivo nunca é escrito, renomeado
// ou apagado, e nada do conteúdo vai para o log.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { NOTICE_TYPES, type NoticeType } from '../storage.js';

export interface LegacyNotice {
  type: NoticeType;
  count: number;
  lastReceivedAt: string;
}

/** O arquivo existe e não pôde ser lido: a importação continua pendente. */
export class LegacyReadError extends Error {
  constructor() {
    super('registro antigo ilegível');
    this.name = 'LegacyReadError';
  }
}

const isCount = (value: unknown): value is number =>
  Number.isSafeInteger(value) && (value as number) >= 0;

const isInstant = (value: unknown): value is string => {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value)) {
    return false;
  }
  const time = Date.parse(value);
  return !Number.isNaN(time) && new Date(time).toISOString() === value;
};

/** Mesma validação da 001: qualquer divergência do formato descarta o arquivo inteiro. */
function parse(content: string): LegacyNotice[] {
  try {
    const data = JSON.parse(content) as {
      total: unknown;
      lastReceivedAt: unknown;
      types: Record<string, { count: unknown; lastReceivedAt: unknown }>;
    };
    if (!isCount(data.total)) return [];
    if (data.lastReceivedAt !== null && !isInstant(data.lastReceivedAt)) return [];
    const notices: LegacyNotice[] = [];
    for (const [name, entry] of Object.entries(data.types)) {
      const type = NOTICE_TYPES.find((known) => known === name);
      if (!type || !isCount(entry.count) || !isInstant(entry.lastReceivedAt)) return [];
      notices.push({ type, count: entry.count, lastReceivedAt: entry.lastReceivedAt });
    }
    return notices;
  } catch {
    // A mensagem do erro citaria o conteúdo do arquivo.
    return [];
  }
}

export async function readLegacyNotices(dataDir: string): Promise<LegacyNotice[]> {
  let content: string;
  try {
    content = await readFile(join(dataDir, 'notices.json'), 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw new LegacyReadError();
  }
  return parse(content);
}
