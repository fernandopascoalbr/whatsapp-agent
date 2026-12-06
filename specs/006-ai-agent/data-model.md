# Data model: Agente de IA

## Etapa 6, `create-agent` (uma transação; sem consultar a integração; repetível)

```sql
CREATE TABLE ai_credential (
  account_id uuid NOT NULL REFERENCES account,
  provider text NOT NULL CHECK (provider IN ('anthropic', 'openai')),
  secret bytea NOT NULL,                  -- v1 | nonce | tag | texto cifrado (AES-256-GCM); nunca o token
  mask text NOT NULL CHECK (char_length(mask) <= 16),   -- "••••" + 4 últimos
  created_at timestamp(3) with time zone NOT NULL,
  PRIMARY KEY (account_id, provider)
);

CREATE TABLE agent (
  connection_id uuid PRIMARY KEY REFERENCES connection,
  enabled boolean NOT NULL DEFAULT false,
  paused_reason text CHECK (paused_reason IN ('auth', 'token_unreadable')),
  provider text CHECK (provider IN ('anthropic', 'openai')),
  model text CHECK (char_length(model) BETWEEN 1 AND 128),
  mode text NOT NULL DEFAULT 'approval' CHECK (mode IN ('approval', 'automatic')),
  prompt text CHECK (char_length(prompt) <= 4000),       -- nulo = prompt padrão
  timezone text NOT NULL DEFAULT 'UTC' CHECK (char_length(timezone) <= 64),
  windows jsonb NOT NULL,                  -- 7 dias x até 3 faixas {start,end} em minutos; padrão 0..1440
  accepted_version smallint,
  accepted_at timestamp(3) with time zone,
  active_from timestamp(3) with time zone, -- marco de ativação (FR-021)
  rule_version integer NOT NULL DEFAULT 0, -- +1 a cada mudança de regra confirmada
  updated_at timestamp(3) with time zone NOT NULL,
  CHECK (jsonb_typeof(windows) = 'array')
);

CREATE TABLE contact_mark (               -- contato de resposta manual, por número (research R7)
  connection_id uuid NOT NULL REFERENCES connection,
  number text NOT NULL CHECK (number ~ '^[0-9]{5,20}$'),
  created_at timestamp(3) with time zone NOT NULL,
  PRIMARY KEY (connection_id, number)
);

CREATE TABLE agent_run (
  id uuid PRIMARY KEY,                     -- também a chave de envio da 005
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
);
CREATE UNIQUE INDEX agent_run_waiting ON agent_run (conversation_id) WHERE state = 'waiting';
CREATE UNIQUE INDEX agent_run_trigger ON agent_run (trigger_message_id) WHERE state <> 'obsolete';
CREATE INDEX agent_run_due ON agent_run (due_at) WHERE state = 'waiting';
CREATE INDEX agent_run_calls ON agent_run (connection_id, call_started_at) WHERE call_started_at IS NOT NULL;
CREATE INDEX agent_run_conversation_calls ON agent_run (conversation_id, call_started_at) WHERE call_started_at IS NOT NULL;
CREATE INDEX agent_run_list ON agent_run (connection_id, seal, created_at DESC, id DESC);
```

- `message.origin` ganha o valor `agent` (sem `CHECK` desde a 005; nenhuma mensagem existente muda, FR-017).
- Conteúdo da conversa: `agent_run` cai com a mensagem de gatilho (`ON DELETE CASCADE`), logo a retenção e
  "apagar tudo" removem rascunhos e registros junto (FR-015). Leitura exige `seal` vigente (005).
- Apagar a conta ou a conexão não existe hoje; `ai_credential` sai na redefinição de senha (FR-003).
- `contact_mark`: o descarte da 005 apaga a marca quando nenhum contato do número resta na conexão; "apagar tudo"
  apaga as marcas da conexão. `check:retention` declara as quatro tabelas, reprova marca sem contato, execução
  sem mensagem, `state`/`reason` fora do declarado e `agent_run` vencido há mais de 1 hora da retenção.
- Janela: validada em código (fim maior que início, sem sobreposição, até 3 faixas por dia, `timezone` aceito por
  `Intl.DateTimeFormat`); a avaliação usa o fuso IANA com horário de verão.
- Transições de `agent_run`: `waiting → calling → draft → dispatching → sent|failed`; `calling → dispatching`
  (automático); `waiting|calling|draft → ignored|cancelled|obsolete|expired|rejected|failed`. `dispatching` é final
  para cancelamento.
