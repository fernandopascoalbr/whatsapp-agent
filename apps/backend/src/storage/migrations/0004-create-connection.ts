import type { Migration } from './types.js';

/**
 * Uma conexão por conta, com o vínculo vigente, e avisos por conexão (data-model da 004). A sessão
 * e os avisos que já existem ficam em uma conexão com o vínculo `operator`: do administrador ou,
 * sem ele e havendo avisos, sem dono até a criação dele. A integração não é consultada.
 */
export const createConnection: Migration = {
  version: 4,
  name: 'create-connection',
  async up({ query }) {
    await query(`CREATE TABLE connection (
      id uuid PRIMARY KEY,
      account_id uuid REFERENCES account,
      link_name text CHECK (link_name ~ '^(operator|wa-[0-9a-f]{32})$'),
      link_state text CHECK (link_state IN ('creating', 'linked', 'ending')),
      CHECK ((link_name IS NULL) = (link_state IS NULL))
    )`);
    await query('CREATE UNIQUE INDEX connection_account_key ON connection (account_id)');
    await query(
      'CREATE UNIQUE INDEX connection_unowned_key ON connection ((true)) WHERE account_id IS NULL',
    );
    await query('CREATE UNIQUE INDEX connection_link_name_key ON connection (link_name)');
    await query(`INSERT INTO connection (id, account_id, link_name, link_state)
      SELECT gen_random_uuid(), (SELECT id FROM account WHERE role = 'administrator'),
        'operator', 'linked'
      WHERE EXISTS (SELECT 1 FROM account WHERE role = 'administrator')
        OR EXISTS (SELECT 1 FROM notice)`);
    await query('ALTER TABLE notice ADD COLUMN connection_id uuid REFERENCES connection');
    await query('UPDATE notice SET connection_id = (SELECT id FROM connection)');
    await query('ALTER TABLE notice ALTER COLUMN connection_id SET NOT NULL');
    await query('ALTER TABLE notice DROP CONSTRAINT notice_pkey');
    await query('ALTER TABLE notice ADD PRIMARY KEY (connection_id, type)');
  },
};
