/** Envia uma instrução na conexão da operação em curso. */
export type Query = (sql: string, values?: unknown[]) => Promise<{ rows: Record<string, unknown>[]; rowCount?: number | null }>;

/** Uma etapa de evolução da estrutura. Roda dentro de uma transação, uma única vez (FR-021). */
export interface Migration {
  version: number;
  name: string;
  up(context: { query: Query; dataDir: string }): Promise<void>;
}
