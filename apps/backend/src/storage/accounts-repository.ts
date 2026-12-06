import { randomUUID } from 'node:crypto';
import type { AccountStore, AttemptState, StoredAccount } from './accounts.js';
import { resetAgentAccess } from './agent-sql.js';
import { insertPreserved, lockPreserved } from './connections-repository.js';
import type { Hooks } from './inbox.js';
import type { Query } from './migrations/index.js';
import { lockAccess, transaction, type Use } from './transaction.js';

const COLUMNS = `account.id, account.name, account.password_hash, account.role, account.active,
  account.must_change_password, account.created_at`;

const toAccount = (row: Record<string, unknown>): StoredAccount => ({
  id: row.id as string,
  name: row.name as string,
  passwordHash: row.password_hash as string,
  role: row.role as StoredAccount['role'],
  active: row.active as boolean,
  mustChangePassword: row.must_change_password as boolean,
  createdAt: row.created_at as Date,
});

const first = (rows: Record<string, unknown>[]) => (rows[0] ? toAccount(rows[0]) : undefined);

const toState = (row: Record<string, unknown>): AttemptState => ({
  failedAt: row.failed_at as Date[],
  pendingAt: row.pending_at as Date[],
  lockedUntil: row.locked_until as Date | null,
  expiresAt: row.expires_at as Date,
});

/**
 * Trava consultiva por chave, até o fim da transação: vale também para a chave que ainda não tem
 * linha. Duas chaves que coincidam no começo apenas esperam uma pela outra.
 */
const lockAttempts = (query: Query, key: Buffer) =>
  query('SELECT pg_advisory_xact_lock(20030001, $1)', [key.readInt32BE(0)]);

export const accountStore = (use: Use, hooks: () => Hooks | undefined = () => undefined): AccountStore => ({
  hasAdministrator: () =>
    use(async (query) => {
      const { rows } = await query("SELECT 1 FROM account WHERE role = 'administrator'");
      return rows.length > 0;
    }),

  findAdministrator: () =>
    use(async (query) =>
      first((await query(`SELECT ${COLUMNS} FROM account WHERE role = 'administrator'`)).rows),
    ),

  // A comparação usa a mesma conversão para minúsculas da chave de tentativas: nenhum texto alcança
  // uma conta por outra chave. O caractere nulo, que o banco recusa, não existe em nome algum.
  findByName: (name) =>
    use(async (query) => {
      const wanted = name.toLowerCase().replaceAll('\0', ' ');
      return first(
        (await query(`SELECT ${COLUMNS} FROM account WHERE lower(name) = $1`, [wanted])).rows,
      );
    }),

  list: () =>
    use(async (query) => {
      const { rows } = await query(
        'SELECT name, role, active, created_at FROM account ORDER BY created_at, lower(name)',
      );
      return rows.map((row) => ({
        name: row.name as string,
        role: row.role as StoredAccount['role'],
        active: row.active as boolean,
        createdAt: row.created_at as Date,
      }));
    }),

  // `ON CONFLICT` decide entre criações simultâneas sem gerar erro, que citaria o nome no log.
  create: (account) =>
    use(async (query) => {
      const id = randomUUID();
      const insert = async () => {
        const { rows } = await query(
          `INSERT INTO account (id, name, password_hash, role, active, must_change_password, created_at)
           VALUES ($1, $2, $3, $4, true, $5, $6) ON CONFLICT DO NOTHING RETURNING id`,
          [id, account.name, account.passwordHash, account.role, account.mustChangePassword, account.createdAt],
        );
        return rows.length > 0;
      };
      if (account.role !== 'administrator') return (await insert()) ? 'created' : 'name-in-use';
      // O administrador nasce com a conexão sem dono ou, não havendo conexão alguma, com a
      // preservada, na mesma transação da conta.
      const created = await transaction(query, async () => {
        await lockPreserved(query);
        if (!(await insert())) return false;
        const { rows } = await query(
          'UPDATE connection SET account_id = $1 WHERE account_id IS NULL RETURNING id',
          [id],
        );
        if (rows.length === 0) await insertPreserved(query, id);
        return true;
      });
      if (created) return 'created';
      const { rows } = await query("SELECT 1 FROM account WHERE role = 'administrator'");
      return rows.length > 0 ? 'administrator-exists' : 'name-in-use';
    }),

  // A conta é travada primeiro, a ordem de toda a aplicação; reativar recomeça a coleta em `now`.
  setActive: (id, active, now = new Date()) =>
    use((query) =>
      transaction(query, async () => {
        const before = await query('SELECT active FROM account WHERE id = $1 FOR NO KEY UPDATE', [id]);
        await query('UPDATE account SET active = $2 WHERE id = $1', [id, active]);
        await hooks()?.at('deactivate:locked');
        if (active) {
          if (before.rows[0]?.active === true) return;
          await query('UPDATE connection SET collect_from = $2 WHERE account_id = $1', [id, now]);
        } else {
          await query('DELETE FROM access WHERE account_id = $1', [id]);
        }
      }),
    ),

  // Quem grava senha condicionada a um acesso trava a conta alvo e só depois o acesso, a ordem de
  // quem desativa: as duas operações nunca esperam uma pela outra em círculo.
  replacePassword: (id, hash, mustChange, attemptKey, requester) =>
    use((query) =>
      transaction(query, async () => {
        if (requester) {
          await query('SELECT 1 FROM account WHERE id = $1 FOR NO KEY UPDATE', [id]);
          if (!(await lockAccess(query, requester.token, requester.now))) return false;
        }
        const { rows } = await query(
          'UPDATE account SET password_hash = $2, must_change_password = $3 WHERE id = $1 RETURNING id',
          [id, hash, mustChange],
        );
        await query('DELETE FROM access WHERE account_id = $1', [id]);
        await lockAttempts(query, attemptKey);
        await query('DELETE FROM login_attempt WHERE name_key = $1', [attemptKey]);
        if (requester?.sealAt) {
          // Ordem: conta, acesso e só então a conexão; senha e selo saem juntos ou nenhum sai.
          await query('SELECT 1 FROM connection WHERE account_id = $1 FOR UPDATE', [id]);
          await hooks()?.at('seal:locked');
          await resetAgentAccess(query, id, requester.sealAt, hooks());
          await query(
            'UPDATE connection SET seal = seal + 1, sealed_at = $2 WHERE account_id = $1',
            [id, requester.sealAt],
          );
          await hooks()?.at('seal:before-commit');
        }
        return rows.length > 0;
      }),
    ),

  changePassword: (id, expectedHash, hash, keep, now) =>
    use((query) =>
      transaction(query, async () => {
        const account = await query(
          `SELECT 1 FROM account WHERE id = $1 AND password_hash = $2 AND active
           FOR NO KEY UPDATE`,
          [id, expectedHash],
        );
        if (account.rows.length === 0) return false;
        const access = await query(
          `SELECT 1 FROM access WHERE token_hash = $2 AND account_id = $1 AND expires_at > $3
           FOR SHARE`,
          [id, keep, now],
        );
        if (access.rows.length === 0) return false;
        await query(
          'UPDATE account SET password_hash = $2, must_change_password = false WHERE id = $1',
          [id, hash],
        );
        await query('DELETE FROM access WHERE account_id = $1 AND token_hash <> $2', [id, keep]);
        return true;
      }),
    ),

  // `FOR SHARE` espera uma desativação ou redefinição em curso e reavalia a condição depois dela.
  openAccess: (id, expectedHash, token, now, expiresAt) =>
    use(async (query) => {
      const { rows } = await query(
        `INSERT INTO access (token_hash, account_id, created_at, expires_at)
         SELECT $3::bytea, id, $4::timestamptz, $5::timestamptz FROM account
         WHERE id = $1 AND password_hash = $2 AND active FOR SHARE
         RETURNING account_id`,
        [id, expectedHash, token, now, expiresAt],
      );
      return rows.length > 0;
    }),

  findAccess: (token, now) =>
    use(async (query) =>
      first(
        (
          await query(
            `SELECT ${COLUMNS} FROM access JOIN account ON account.id = access.account_id
             WHERE access.token_hash = $1 AND access.expires_at > $2 AND account.active`,
            [token, now],
          )
        ).rows,
      ),
    ),

  endAccess: (token) =>
    use(async (query) => {
      await query('DELETE FROM access WHERE token_hash = $1', [token]);
    }),

  updateAttempts: (key, change) =>
    use((query) =>
      transaction(query, async () => {
        await lockAttempts(query, key);
        const { rows } = await query(
          `SELECT failed_at, pending_at, locked_until, expires_at FROM login_attempt
           WHERE name_key = $1`,
          [key],
        );
        const { state, result } = change(rows[0] ? toState(rows[0]) : undefined);
        if (!state) {
          await query('DELETE FROM login_attempt WHERE name_key = $1', [key]);
        } else {
          await query(
            `INSERT INTO login_attempt (name_key, failed_at, pending_at, locked_until, expires_at)
             VALUES ($1, $2, $3, $4, $5)
             ON CONFLICT (name_key) DO UPDATE SET failed_at = EXCLUDED.failed_at,
               pending_at = EXCLUDED.pending_at, locked_until = EXCLUDED.locked_until,
               expires_at = EXCLUDED.expires_at`,
            [key, state.failedAt, state.pendingAt, state.lockedUntil, state.expiresAt],
          );
        }
        return result;
      }),
    ),

  purgeExpired: (now) =>
    use(async (query) => {
      await query('DELETE FROM access WHERE expires_at <= $1', [now]);
      await query('DELETE FROM login_attempt WHERE expires_at <= $1', [now]);
    }),
});
