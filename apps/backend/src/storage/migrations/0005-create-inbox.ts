import type { Migration } from './types.js';

/**
 * Caixa de entrada: configuração por conexão (retenção, aceite, selo) e o conteúdo das mensagens
 * (data-model da 005, "Etapa 5"). Conexões existentes ficam com retenção de 30 dias, sem aceite e
 * sem início de coleta: nada é coletado até o aceite. A integração não é consultada.
 */
export const createInbox: Migration = {
  version: 5,
  name: 'create-inbox',
  async up({ query }) {
    await query(`ALTER TABLE connection
      ADD COLUMN retention_days smallint NOT NULL DEFAULT 30 CHECK (retention_days BETWEEN 1 AND 180),
      ADD COLUMN accepted_version smallint,
      ADD COLUMN accepted_at timestamp(3) with time zone,
      ADD COLUMN collect_from timestamp(3) with time zone,
      ADD COLUMN seal integer NOT NULL DEFAULT 0,
      ADD COLUMN erase_seal integer NOT NULL DEFAULT 0,
      ADD COLUMN sealed_at timestamp(3) with time zone`);

    await query(`CREATE TABLE contact (
      id uuid PRIMARY KEY,
      connection_id uuid NOT NULL REFERENCES connection,
      seal integer NOT NULL,
      number text NOT NULL CHECK (number ~ '^[0-9]{5,20}$'),
      name text CHECK (char_length(name) <= 256),
      created_at timestamp(3) with time zone NOT NULL
    )`);
    await query('CREATE UNIQUE INDEX contact_key ON contact (connection_id, seal, number)');

    await query(`CREATE TABLE conversation (
      id uuid PRIMARY KEY,
      connection_id uuid NOT NULL REFERENCES connection,
      seal integer NOT NULL,
      kind text NOT NULL CHECK (kind IN ('direct', 'group')),
      contact_id uuid REFERENCES contact,
      group_jid text CHECK (char_length(group_jid) <= 64),
      group_name text CHECK (char_length(group_name) <= 256),
      group_name_at timestamp(3) with time zone,
      last_at timestamp(3) with time zone NOT NULL,
      CHECK ((kind = 'direct') = (contact_id IS NOT NULL)),
      CHECK ((kind = 'group') = (group_jid IS NOT NULL))
    )`);
    await query(`CREATE UNIQUE INDEX conversation_contact_key
      ON conversation (connection_id, seal, contact_id) WHERE contact_id IS NOT NULL`);
    await query(`CREATE UNIQUE INDEX conversation_group_key
      ON conversation (connection_id, seal, group_jid) WHERE group_jid IS NOT NULL`);
    await query(
      'CREATE INDEX conversation_list ON conversation (connection_id, seal, last_at DESC, id DESC)',
    );

    await query(`CREATE TABLE message (
      id uuid PRIMARY KEY,
      connection_id uuid NOT NULL REFERENCES connection,
      conversation_id uuid NOT NULL REFERENCES conversation,
      seal integer NOT NULL,
      external_id text CHECK (char_length(external_id) <= 128),
      at timestamp(3) with time zone NOT NULL,
      origin text NOT NULL,
      kind text NOT NULL,
      text text CHECK (char_length(text) <= 65536),
      text_truncated boolean NOT NULL DEFAULT false,
      author_name text CHECK (char_length(author_name) <= 256),
      author_number text CHECK (author_number ~ '^[0-9]{5,20}$'),
      media_bytes bigint,
      media_state text CHECK (media_state IN ('stored', 'not_stored')),
      media_reason text CHECK (media_reason IN ('too_large','quota','not_delivered','not_image','dimensions')),
      image_mime text CHECK (image_mime IN ('image/jpeg', 'image/png', 'image/webp')),
      image_bytes integer,
      image_width integer,
      image_height integer,
      send_state text CHECK (send_state IN ('sending','sent','failed','unconfirmed')),
      send_error text CHECK (send_error IN ('INTEGRATION_UNAVAILABLE', 'REJECTED')),
      send_key uuid,
      send_key_at timestamp(3) with time zone
    )`);
    await query(`CREATE UNIQUE INDEX message_external_key
      ON message (connection_id, seal, external_id) WHERE external_id IS NOT NULL`);
    await query(`CREATE UNIQUE INDEX message_send_key
      ON message (connection_id, seal, send_key) WHERE send_key IS NOT NULL`);
    await query('CREATE INDEX message_thread ON message (conversation_id, at DESC, id DESC)');
    await query(`CREATE INDEX message_media ON message (connection_id, seal, at DESC, id DESC)
      WHERE kind <> 'text' AND kind <> 'unsupported'`);
    await query('CREATE INDEX message_expiry ON message (connection_id, at)');
    await query(`CREATE INDEX message_quota ON message (connection_id) INCLUDE (image_bytes)
      WHERE media_state = 'stored'`);

    await query(`CREATE TABLE image_file (
      message_id uuid PRIMARY KEY REFERENCES message ON DELETE CASCADE,
      data bytea NOT NULL
    )`);
  },
};
