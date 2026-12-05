// Etapas na ordem em que são aplicadas, em qualquer ambiente. Uma etapa publicada não muda: a
// evolução é sempre uma etapa nova no fim, declarada também em infra/scripts/check-retention.mjs.
import { createNotice } from './0001-create-notice.js';
import { importLegacyNotices } from './0002-import-legacy-notices.js';
import type { Migration } from './types.js';

export const migrations: readonly Migration[] = [createNotice, importLegacyNotices];

export type { Migration, Query } from './types.js';
