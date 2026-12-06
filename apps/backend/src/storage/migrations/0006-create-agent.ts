import type { Migration } from './types.js';

/**
 * Agente de IA: credenciais cifradas, configuração por conexão, marcas de contato manual e execuções
 * (data-model da 006, "Etapa 6"). Nenhuma linha existente muda e nenhuma mensagem é reescrita
 * (`message.origin` ganha o valor `agent` sem `CHECK`). A integração não é consultada.
 */
export const createAgent: Migration = {
  version: 6,
  name: 'create-agent',
  async up({ query }) {
    await query(`CREATE TABLE ai_credential (
      account_id uuid NOT NULL REFERENCES account,
      provider text NOT NULL CHECK (provider IN ('anthropic', 'openai')),
      secret bytea NOT NULL,
      mask text NOT NULL CHECK (char_length(mask) <= 16),
      created_at timestamp(3) with time zone NOT NULL,
      PRIMARY KEY (account_id, provider)
    )`);

    await query(`CREATE TABLE agent (
      connection_id uuid PRIMARY KEY REFERENCES connection,
      enabled boolean NOT NULL DEFAULT false,
      paused_reason text CHECK (paused_reason IN ('auth', 'token_unreadable')),
      provider text CHECK (provider IN ('anthropic', 'openai')),
      model text CHECK (char_length(model) BETWEEN 1 AND 128),
      mode text NOT NULL DEFAULT 'approval' CHECK (mode IN ('approval', 'automatic')),
      prompt text CHECK (char_length(prompt) <= 4000),
      timezone text NOT NULL DEFAULT 'UTC' CHECK (char_length(timezone) <= 64),
      windows jsonb NOT NULL,
      accepted_version smallint,
      accepted_at timestamp(3) with time zone,
      active_from timestamp(3) with time zone,
      rule_version integer NOT NULL DEFAULT 0,
      updated_at timestamp(3) with time zone NOT NULL,
      CHECK (jsonb_typeof(windows) = 'array')
    )`);

    await query(`CREATE TABLE contact_mark (
      connection_id uuid NOT NULL REFERENCES connection,
      number text NOT NULL CHECK (number ~ '^[0-9]{5,20}$'),
      created_at timestamp(3) with time zone NOT NULL,
      PRIMARY KEY (connection_id, number)
    )`);

    await query(`CREATE TABLE agent_run (
      id uuid PRIMARY KEY,
      connection_id uuid NOT NULL REFERENCES connection,
      conversation_id uuid NOT NULL REFERENCES conversation ON DELETE CASCADE,
      trigger_message_id uuid NOT NULL REFERENCES message ON DELETE CASCADE,
      seal integer NOT NULL,
      state text NOT NULL CHECK (state IN ('waiting','calling','draft','dispatching','sent','failed',
                                           'ignored','cancelled','rejected','expired','obsolete')),
      reason text CHECK (reason IN ('group','manual','off','paused','no_accept','no_token','account_disabled',
        'not_linked','sealed','out_of_window','before_activation','not_text','owner_replied','limit','stale',
        'rule_changed','empty','too_long','auth','quota','timeout','unavailable','invalid_response',
        'interrupted','send_failed','replaced','user')),
      mode text NOT NULL CHECK (mode IN ('approval', 'automatic')),
      due_at timestamp(3) with time zone NOT NULL,
      call_started_at timestamp(3) with time zone,
      rule_version_at_call integer,
      draft_text text CHECK (char_length(draft_text) <= 4096),
      draft_expires_at timestamp(3) with time zone,
      decision text CHECK (decision IN ('approved', 'approved_edited', 'rejected')),
      created_at timestamp(3) with time zone NOT NULL,
      updated_at timestamp(3) with time zone NOT NULL
    )`);
    await query(
      "CREATE UNIQUE INDEX agent_run_waiting ON agent_run (conversation_id) WHERE state = 'waiting'",
    );
    await query(
      "CREATE UNIQUE INDEX agent_run_trigger ON agent_run (trigger_message_id) WHERE state <> 'obsolete'",
    );
    await query("CREATE INDEX agent_run_due ON agent_run (due_at) WHERE state = 'waiting'");
    await query(
      'CREATE INDEX agent_run_calls ON agent_run (connection_id, call_started_at) WHERE call_started_at IS NOT NULL',
    );
    await query(
      'CREATE INDEX agent_run_conversation_calls ON agent_run (conversation_id, call_started_at) WHERE call_started_at IS NOT NULL',
    );
    await query(
      'CREATE INDEX agent_run_list ON agent_run (connection_id, seal, created_at DESC, id DESC)',
    );
  },
};
