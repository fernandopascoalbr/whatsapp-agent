// Executor das etapas (contracts/storage.md, "Preparação"). Não exige poderes administrativos: o
// usuário do backend é dono do banco.
import { LegacyReadError } from './migrations/legacy-notices.js';
import type { Migration, Query } from './migrations/index.js';

export type PreparationCause = 'newer-version' | 'step' | 'legacy-unreadable';

/** Causa identificada de uma preparação que não pode concluir; sem texto vindo do banco. */
export class PreparationError extends Error {
  constructor(
    readonly reason: PreparationCause,
    readonly step?: number,
  ) {
    super('preparação do armazenamento pendente');
    this.name = 'PreparationError';
  }
}

/** Trava consultiva da transação: uma preparação por vez. O número só precisa ser constante. */
const LOCK = 'SELECT pg_advisory_xact_lock(20020001)';

export async function readVersions(query: Query): Promise<number[]> {
  const { rows } = await query('SELECT version FROM schema_migration ORDER BY version');
  return rows.map((row) => Number(row.version));
}

/** `true` quando as versões aplicadas são o começo da sequência conhecida pelo código. */
const isPrefix = (applied: number[], steps: readonly Migration[]) =>
  applied.every((version, index) => version === steps[index]?.version);

async function apply(query: Query, step: Migration, dataDir: string): Promise<void> {
  await query('BEGIN');
  try {
    await query(LOCK);
    // Outra preparação pode ter aplicado a etapa enquanto esta esperava a trava.
    if (!(await readVersions(query)).includes(step.version)) {
      await step.up({ query, dataDir });
      await query('INSERT INTO schema_migration (version, name) VALUES ($1, $2)', [
        step.version,
        step.name,
      ]);
    }
    await query('COMMIT');
  } catch (error) {
    // Se nem o ROLLBACK passa, a conexão se perdeu: o problema não é da etapa.
    await query('ROLLBACK').catch(() => Promise.reject(error));
    if (error instanceof LegacyReadError) throw new PreparationError('legacy-unreadable');
    throw new PreparationError('step', step.version);
  }
}

export async function migrate(
  query: Query,
  steps: readonly Migration[],
  dataDir: string,
): Promise<void> {
  await query('BEGIN');
  await query(LOCK);
  await query(
    'CREATE TABLE IF NOT EXISTS schema_migration (version integer PRIMARY KEY, name text NOT NULL)',
  );
  await query('COMMIT');

  const applied = await readVersions(query);
  // Antes de qualquer alteração: um armazenamento mais novo que o código não é tocado.
  if (!isPrefix(applied, steps)) throw new PreparationError('newer-version');
  for (const step of steps.slice(applied.length)) await apply(query, step, dataDir);
}
