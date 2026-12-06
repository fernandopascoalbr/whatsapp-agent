/** Credenciais e configuração do agente (FR-001, FR-004, FR-021): toda mudança de regra trava a conexão. */
import { randomUUID } from 'node:crypto';
import {
  AGENT_NOTICE_VERSION,
  type AgentConfig,
  type AgentCredentialStore,
  type AgentSettingsStore,
  type AiProvider,
  type WindowRange,
} from './agent.js';
import { CURRENT_ACCEPT_VERSION } from './inbox.js';
import {
  bumpRuleVersion,
  lockConnection,
  obsoleteConnectionDrafts,
} from './agent-sql.js';
import type { Query } from './migrations/index.js';
import { lockAccess, transaction, type Use } from './transaction.js';

export const DEFAULT_WINDOWS: WindowRange[][] = Array.from({ length: 7 }, () => [{ start: 0, end: 1440 }]);

const toConfig = (row: Record<string, unknown>): AgentConfig => ({
  connectionId: row.connection_id as string,
  enabled: row.enabled as boolean,
  pausedReason: (row.paused_reason as AgentConfig['pausedReason']) ?? null,
  provider: (row.provider as AiProvider | null) ?? null,
  model: (row.model as string | null) ?? null,
  mode: row.mode as AgentConfig['mode'],
  prompt: (row.prompt as string | null) ?? null,
  timezone: row.timezone as string,
  windows: row.windows as WindowRange[][],
  acceptedVersion: (row.accepted_version as number | null) ?? null,
  acceptedAt: (row.accepted_at as Date | null) ?? null,
  activeFrom: (row.active_from as Date | null) ?? null,
  ruleVersion: row.rule_version as number,
  updatedAt: row.updated_at as Date,
});

/** Conexão da conta, criada (sem aceite da 005) se ainda não existe; devolve o identificador. */
async function ensureConnection(query: Query, accountId: string): Promise<string> {
  await query('INSERT INTO connection (id, account_id) VALUES ($1, $2) ON CONFLICT (account_id) DO NOTHING', [
    randomUUID(),
    accountId,
  ]);
  const { rows } = await query('SELECT id FROM connection WHERE account_id = $1', [accountId]);
  return rows[0]?.id as string;
}

const connectionOf = async (query: Query, accountId: string): Promise<string | undefined> =>
  ((await query('SELECT id FROM connection WHERE account_id = $1', [accountId])).rows[0]?.id as
    | string
    | undefined);

async function loadConfig(query: Query, connectionId: string): Promise<AgentConfig | undefined> {
  const { rows } = await query('SELECT * FROM agent WHERE connection_id = $1', [connectionId]);
  return rows[0] ? toConfig(rows[0]) : undefined;
}

const hasToken = async (query: Query, accountId: string, provider: AiProvider | null): Promise<boolean> =>
  provider !== null &&
  (await query('SELECT 1 FROM ai_credential WHERE account_id = $1 AND provider = $2', [accountId, provider]))
    .rows.length > 0;

export const agentCredentials = (use: Use): AgentCredentialStore => ({
  list: (accountId) =>
    use(async (query) => {
      const { rows } = await query(
        'SELECT provider, mask, secret FROM ai_credential WHERE account_id = $1 ORDER BY provider',
        [accountId],
      );
      return rows.map((row) => ({
        provider: row.provider as AiProvider,
        mask: row.mask as string,
        secret: row.secret as Buffer,
      }));
    }),

  find: (accountId, provider) =>
    use(async (query) => {
      const { rows } = await query('SELECT secret FROM ai_credential WHERE account_id = $1 AND provider = $2', [
        accountId,
        provider,
      ]);
      return rows[0]?.secret as Buffer | undefined;
    }),

  save: (accountId, provider, secret, mask, access, now) =>
    use((query) =>
      transaction(query, async () => {
        if (!(await lockAccess(query, access, now))) return false;
        await query('DELETE FROM ai_credential WHERE account_id = $1 AND provider = $2', [accountId, provider]);
        await query(
          'INSERT INTO ai_credential (account_id, provider, secret, mask, created_at) VALUES ($1, $2, $3, $4, $5)',
          [accountId, provider, secret, mask, now],
        );
        return true;
      }),
    ),

  remove: (accountId, provider, access, now) =>
    use((query) =>
      transaction(query, async () => {
        if (!(await lockAccess(query, access, now))) return false;
        const connectionId = await connectionOf(query, accountId);
        if (connectionId) await lockConnection(query, connectionId);
        await query('DELETE FROM ai_credential WHERE account_id = $1 AND provider = $2', [accountId, provider]);
        if (connectionId) {
          const done = await query(
            'UPDATE agent SET enabled = false, updated_at = $3 WHERE connection_id = $1 AND provider = $2',
            [connectionId, provider, now],
          );
          if ((done.rowCount ?? 0) > 0) {
            await bumpRuleVersion(query, connectionId);
            await obsoleteConnectionDrafts(query, connectionId, now, 'no_token');
          }
        }
        return true;
      }),
    ),

  markUnreadable: (accountId, provider, now) =>
    use((query) =>
      transaction(query, async () => {
        const connectionId = await connectionOf(query, accountId);
        if (!connectionId) return;
        await lockConnection(query, connectionId);
        const done = await query(
          `UPDATE agent SET paused_reason = 'token_unreadable', updated_at = $3
           WHERE connection_id = $1 AND provider = $2 AND paused_reason IS NULL`,
          [connectionId, provider, now],
        );
        if ((done.rowCount ?? 0) > 0) {
          await bumpRuleVersion(query, connectionId);
          await obsoleteConnectionDrafts(query, connectionId, now, 'paused');
        }
      }),
    ),
});

export const agentSettings = (use: Use): AgentSettingsStore => ({
  settings: (accountId) =>
    use(async (query) => {
      const tokens = (
        await query('SELECT provider FROM ai_credential WHERE account_id = $1 ORDER BY provider', [accountId])
      ).rows.map((row) => row.provider as AiProvider);
      const connection = await query(
        'SELECT id, accepted_version, collect_from FROM connection WHERE account_id = $1',
        [accountId],
      );
      const row = connection.rows[0];
      if (!row) return { config: null, collecting: false, tokens, pendingCount: 0 };
      const id = row.id as string;
      const pending = await query(
        `SELECT count(*)::int AS n FROM agent_run r JOIN connection c ON c.id = r.connection_id AND c.seal = r.seal
         WHERE r.connection_id = $1 AND r.state = 'draft'`,
        [id],
      );
      return {
        config: (await loadConfig(query, id)) ?? null,
        // Mesmo critério de `lockConnection`: aceite da 005 na versão vigente e coleta iniciada.
        collecting: row.collect_from !== null && row.accepted_version === CURRENT_ACCEPT_VERSION,
        tokens,
        pendingCount: Number(pending.rows[0]?.n ?? 0),
      };
    }),

  save: (accountId, input, access, now) =>
    use((query) =>
      transaction(query, async () => {
        if (!(await lockAccess(query, access, now))) return 'denied';
        const connectionId = await ensureConnection(query, accountId);
        const facts = await lockConnection(query, connectionId);
        const before = await loadConfig(query, connectionId);
        if (input.enabled) {
          const accepted = before?.acceptedVersion === AGENT_NOTICE_VERSION;
          if (!facts?.collecting || !accepted || !(await hasToken(query, accountId, input.provider))) {
            return 'not_ready';
          }
        }
        // Marco de ativação (FR-021): ligar, religar e trocar de provedor; retomar fica em `resume`.
        const providerChanged = before?.provider !== undefined && before.provider !== input.provider;
        const activates = input.enabled && (!before?.enabled || providerChanged);
        const activeFrom = activates ? now : (before?.activeFrom ?? null);
        await query(
          `INSERT INTO agent (connection_id, enabled, provider, model, mode, prompt, timezone, windows,
             active_from, rule_version, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, 0, $10)
           ON CONFLICT (connection_id) DO UPDATE SET enabled = EXCLUDED.enabled, provider = EXCLUDED.provider,
             model = EXCLUDED.model, mode = EXCLUDED.mode, prompt = EXCLUDED.prompt,
             timezone = EXCLUDED.timezone, windows = EXCLUDED.windows, active_from = EXCLUDED.active_from,
             updated_at = EXCLUDED.updated_at`,
          [
            connectionId,
            input.enabled,
            input.provider,
            input.model,
            input.mode,
            input.prompt,
            input.timezone,
            JSON.stringify(input.windows),
            activeFrom,
            now,
          ],
        );
        await bumpRuleVersion(query, connectionId);
        if (before?.enabled && !input.enabled) await obsoleteConnectionDrafts(query, connectionId, now, 'off');
        else if (providerChanged) await obsoleteConnectionDrafts(query, connectionId, now, 'rule_changed');
        return 'saved';
      }),
    ),

  accept: (accountId, access, now) =>
    use((query) =>
      transaction(query, async () => {
        if (!(await lockAccess(query, access, now))) return false;
        const connectionId = await ensureConnection(query, accountId);
        await lockConnection(query, connectionId);
        await query(
          `INSERT INTO agent (connection_id, windows, accepted_version, accepted_at, rule_version, updated_at)
           VALUES ($1, $2::jsonb, $3, $4, 0, $4)
           ON CONFLICT (connection_id) DO UPDATE
             SET accepted_version = EXCLUDED.accepted_version, accepted_at = EXCLUDED.accepted_at,
               updated_at = EXCLUDED.updated_at
             WHERE agent.accepted_version IS DISTINCT FROM EXCLUDED.accepted_version`,
          [connectionId, JSON.stringify(DEFAULT_WINDOWS), AGENT_NOTICE_VERSION, now],
        );
        await bumpRuleVersion(query, connectionId);
        return true;
      }),
    ),

  resume: (accountId, access, now) =>
    use((query) =>
      transaction(query, async () => {
        if (!(await lockAccess(query, access, now))) return 'denied';
        const connectionId = await connectionOf(query, accountId);
        if (!connectionId) return 'not_ready';
        await lockConnection(query, connectionId);
        const config = await loadConfig(query, connectionId);
        if (!config?.pausedReason || !(await hasToken(query, accountId, config.provider))) return 'not_ready';
        await query(
          'UPDATE agent SET paused_reason = NULL, active_from = $2, updated_at = $2 WHERE connection_id = $1',
          [connectionId, now],
        );
        await bumpRuleVersion(query, connectionId);
        return 'saved';
      }),
    ),
});
