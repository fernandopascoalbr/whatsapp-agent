import { readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/** Conjunto fechado: nenhum texto vindo do aviso é gravado (data-model). */
const TYPES = ['messages.upsert', 'connection.update', 'other'] as const;

export type NoticeType = (typeof TYPES)[number];

export interface Notices {
  total: number;
  lastReceivedAt: string | null;
  types: Partial<Record<NoticeType, { count: number; lastReceivedAt: string }>>;
}

const empty = (): Notices => ({ total: 0, lastReceivedAt: null, types: {} });

const isCount = (value: unknown): value is number =>
  Number.isSafeInteger(value) && (value as number) >= 0;

const isInstant = (value: unknown): value is string =>
  typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value);

/** Reconstrói o registro campo a campo; qualquer divergência do formato zera. */
function parse(content: string): Notices {
  try {
    const data = JSON.parse(content) as Notices;
    if (!isCount(data.total)) return empty();
    if (data.lastReceivedAt !== null && !isInstant(data.lastReceivedAt)) return empty();
    const result: Notices = { total: data.total, lastReceivedAt: data.lastReceivedAt, types: {} };
    for (const [type, entry] of Object.entries(data.types)) {
      if (!(TYPES as readonly string[]).includes(type)) return empty();
      if (!isCount(entry.count) || !isInstant(entry.lastReceivedAt)) return empty();
      result.types[type as NoticeType] = { count: entry.count, lastReceivedAt: entry.lastReceivedAt };
    }
    return result;
  } catch {
    // A mensagem do erro citaria o conteúdo do arquivo; nada é registrado.
    return empty();
  }
}

/** Tipo, horário e contagem dos avisos, em arquivo no volume do backend (research R11). */
export class NoticesStore {
  private queue: Promise<unknown> = Promise.resolve();
  private readonly file: string;

  constructor(dataDir: string) {
    this.file = join(dataDir, 'notices.json');
  }

  async read(): Promise<Notices> {
    try {
      return parse(await readFile(this.file, 'utf8'));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return empty();
      throw error;
    }
  }

  /** Serializado: cada registro lê, soma e grava antes do próximo. */
  record(event: string): Promise<void> {
    const type = TYPES.find((known) => known === event) ?? 'other';
    const result = this.queue.then(() => this.add(type));
    this.queue = result.catch(() => {});
    return result;
  }

  private async add(type: NoticeType): Promise<void> {
    const notices = await this.read();
    const now = new Date().toISOString();
    notices.total += 1;
    notices.lastReceivedAt = now;
    notices.types[type] = { count: (notices.types[type]?.count ?? 0) + 1, lastReceivedAt: now };
    // Escrita atômica: uma queda no meio não deixa o arquivo pela metade.
    const temporary = `${this.file}.tmp`;
    await writeFile(temporary, JSON.stringify(notices), { mode: 0o600 });
    await rename(temporary, this.file);
  }
}
