/** Fragmentos de SQL sobre o conteúdo da caixa de entrada: único lugar com leitura de `message`. */
import { IMAGE_QUOTA_BYTES } from './inbox.js';
import type { Query } from './migrations/index.js';

/** A mensagem já guardada nesse selo, pelo identificador externo (repetição do aviso). */
export async function messageExists(
  query: Query,
  connectionId: string,
  seal: number,
  externalId: string,
): Promise<boolean> {
  const { rows } = await query(
    'SELECT 1 FROM message WHERE connection_id = $1 AND seal = $2 AND external_id = $3',
    [connectionId, seal, externalId],
  );
  return rows.length > 0;
}

/** Cabe mais `bytes` de imagem na conexão? Soma tudo o que está guardado, inclusive selado. */
export async function fitsQuota(query: Query, connectionId: string, bytes: number): Promise<boolean> {
  const { rows } = await query(
    `SELECT COALESCE(SUM(image_bytes), 0)::bigint AS used FROM message
     WHERE connection_id = $1 AND media_state = 'stored'`,
    [connectionId],
  );
  return Number(rows[0]?.used ?? 0) + bytes <= IMAGE_QUOTA_BYTES;
}
