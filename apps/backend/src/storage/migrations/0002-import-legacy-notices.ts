import { readLegacyNotices } from './legacy-notices.js';
import type { Migration } from './types.js';

/**
 * Importa o registro antigo. Fica registrada na mesma transação das linhas: acontece exatamente uma
 * vez (FR-023).
 */
export const importLegacyNotices: Migration = {
  version: 2,
  name: 'import-legacy-notices',
  async up({ query, dataDir }) {
    for (const notice of await readLegacyNotices(dataDir)) {
      await query('INSERT INTO notice (type, count, last_received_at) VALUES ($1, $2, $3)', [
        notice.type,
        notice.count,
        notice.lastReceivedAt,
      ]);
    }
  },
};
