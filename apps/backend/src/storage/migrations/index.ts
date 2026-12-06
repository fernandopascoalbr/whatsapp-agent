// Etapas na ordem em que são aplicadas, em qualquer ambiente. Uma etapa publicada não muda: a
// evolução é sempre uma etapa nova no fim, declarada também em infra/scripts/check-retention.mjs.
import { createNotice } from './0001-create-notice.js';
import { importLegacyNotices } from './0002-import-legacy-notices.js';
import { createAccounts } from './0003-create-accounts.js';
import { createConnection } from './0004-create-connection.js';
import { createInbox } from './0005-create-inbox.js';
import { createAgent } from './0006-create-agent.js';
import type { Migration } from './types.js';

export const migrations: readonly Migration[] = [
  createNotice,
  importLegacyNotices,
  createAccounts,
  createConnection,
  createInbox,
  createAgent,
];

export type { Migration, Query } from './types.js';
