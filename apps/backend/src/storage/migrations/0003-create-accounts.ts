import type { Migration } from './types.js';

/**
 * Contas, acessos e controle de tentativas (data-model da 003). Nenhuma conta é criada aqui (FR-006)
 * e a tabela de avisos não é tocada.
 */
export const createAccounts: Migration = {
  version: 3,
  name: 'create-accounts',
  async up({ query }) {
    await query(`CREATE TABLE account (
      id uuid PRIMARY KEY,
      name text NOT NULL CHECK (name ~ '^[A-Za-z0-9._-]{3,32}$'),
      password_hash text NOT NULL,
      role text NOT NULL CHECK (role IN ('administrator', 'common')),
      active boolean NOT NULL,
      must_change_password boolean NOT NULL,
      created_at timestamptz(3) NOT NULL,
      CHECK (role = 'common' OR (active AND NOT must_change_password))
    )`);
    await query('CREATE UNIQUE INDEX account_name_key ON account (lower(name))');
    await query(
      "CREATE UNIQUE INDEX account_single_administrator ON account (role) WHERE role = 'administrator'",
    );
    await query(`CREATE TABLE access (
      token_hash bytea PRIMARY KEY CHECK (octet_length(token_hash) = 32),
      account_id uuid NOT NULL REFERENCES account,
      created_at timestamptz(3) NOT NULL,
      expires_at timestamptz(3) NOT NULL
    )`);
    await query('CREATE INDEX access_account_id_idx ON access (account_id)');
    await query(`CREATE TABLE login_attempt (
      name_key bytea PRIMARY KEY CHECK (octet_length(name_key) = 32),
      failed_at timestamptz(3)[] NOT NULL,
      pending_at timestamptz(3)[] NOT NULL,
      locked_until timestamptz(3),
      expires_at timestamptz(3) NOT NULL
    )`);
  },
};
