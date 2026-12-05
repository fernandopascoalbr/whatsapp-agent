import type { Migration } from './types.js';

/** Registro de avisos: somente tipo do conjunto fechado, quantidade e horário (data-model). */
export const createNotice: Migration = {
  version: 1,
  name: 'create-notice',
  async up({ query }) {
    await query(`CREATE TABLE notice (
      type text PRIMARY KEY CHECK (type IN ('messages.upsert', 'connection.update', 'other')),
      count bigint NOT NULL CHECK (count >= 0),
      last_received_at timestamptz(3) NOT NULL
    )`);
  },
};
