// Apoio dos testes do serializador do agente sobre o PostgreSQL real (plan, "Serializador").
// Pausas por hooks no padrão de inbox-harness.ts, relógio injetado, provedor simulado contável.
// Somente dados sintéticos.
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { bumpRuleVersion, lockConnection } from '../src/storage/agent-sql.js';
import type { BeginCallResult, FinishCallResult, BeginDispatchResult } from '../src/storage/agent.js';
import type { PostgresStorage } from '../src/storage/postgres-storage.js';
import { connection, direct, HOUR, later, LINK, NOW, Pauses, useInbox } from './inbox-harness.js';

export { direct, HOUR, later, LINK, NOW, Pauses, useInbox };
export type Sql = (sql: string, values?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;

export const ALL_DAY = JSON.stringify(
  Array.from({ length: 7 }, () => [{ start: 0, end: 1440 }]),
);
export const NO_DAY = JSON.stringify(Array.from({ length: 7 }, () => []));
/** O gatilho chega um minuto antes de `NOW`; o agente foi ligado um dia antes. */
export const TRIGGER_AT = later(-60_000);

/** Provedor simulado: conta as chamadas; nenhuma passa por rede. */
export class CountingProvider {
  calls = 0;
  text = 'resposta sintetica do provedor simulado';
  call(): string {
    this.calls += 1;
    return this.text;
  }
}

export interface ScenarioOptions {
  mode?: 'approval' | 'automatic';
  /** Conversa de grupo em vez de individual. */
  group?: boolean;
  kind?: string;
  origin?: string;
  triggerText?: string | null;
  linkName?: string;
  owner?: string;
  number?: string;
}

type Inbox = ReturnType<typeof useInbox>;
export type Scenario = Awaited<ReturnType<typeof buildScenario>>;

async function buildScenario(t: Inbox, storage: PostgresStorage, options: ScenarioOptions = {}) {
    const session = await t.linked(storage, { name: options.linkName, owner: options.owner });
    const accountId = session.owner.id;
    const connectionId = (await t.rows('SELECT id FROM connection WHERE account_id = $1', [accountId]))[0]
      ?.id as string;
    const mode = options.mode ?? 'approval';
    await t.admin().query(
      `INSERT INTO agent (connection_id, enabled, provider, model, mode, timezone, windows,
         accepted_version, accepted_at, active_from, rule_version, updated_at)
       VALUES ($1, true, 'anthropic', 'modelo-sintetico', $2, 'UTC', $3::jsonb, 1, $4, $5, 0, $4)`,
      [connectionId, mode, ALL_DAY, NOW, later(-24 * HOUR)],
    );
    await t.admin().query(
      `INSERT INTO ai_credential (account_id, provider, secret, mask, created_at)
       VALUES ($1, 'anthropic', '\\x00', '••••0000', $2)`,
      [accountId, NOW],
    );

    const number = options.number ?? '5511999990001';
    let contactId: string | null = null;
    if (!options.group) {
      contactId = randomUUID();
      await t.admin().query(
        `INSERT INTO contact (id, connection_id, seal, number, name, created_at) VALUES ($1, $2, 0, $3, NULL, $4)`,
        [contactId, connectionId, number, NOW],
      );
    }

    /** Conversa nova do mesmo contato (ou de outro número) com uma mensagem e uma execução `waiting`. */
    async function conversation(own: { number?: string; group?: boolean } = {}) {
      let contact = contactId;
      if (own.number) {
        contact = randomUUID();
        await t.admin().query(
          `INSERT INTO contact (id, connection_id, seal, number, name, created_at) VALUES ($1, $2, 0, $3, NULL, $4)`,
          [contact, connectionId, own.number, NOW],
        );
      }
      const group = own.group ?? (options.group && !own.number);
      const id = randomUUID();
      await t.admin().query(
        `INSERT INTO conversation (id, connection_id, seal, kind, contact_id, group_jid, last_at)
         VALUES ($1, $2, 0, $3, $4, $5, $6)`,
        [id, connectionId, group ? 'group' : 'direct', group ? null : contact, group ? `g-${id}@g.us` : null, NOW],
      );
      return id;
    }

    async function message(
      conversationId: string,
      changes: { at?: Date; origin?: string; kind?: string; text?: string | null; sendKey?: string } = {},
    ) {
      const id = randomUUID();
      await t.admin().query(
        `INSERT INTO message (id, connection_id, conversation_id, seal, external_id, at, origin, kind, text, send_key, send_key_at)
         VALUES ($1, $2, $3, 0, $4, $5, $6, $7, $8, $9, $10)`,
        [
          id,
          connectionId,
          conversationId,
          `ext-${id}`,
          changes.at ?? TRIGGER_AT,
          changes.origin ?? 'received',
          changes.kind ?? 'text',
          changes.text === undefined ? 'mensagem sintetica' : changes.text,
          changes.sendKey ?? null,
          changes.sendKey ? (changes.at ?? TRIGGER_AT) : null,
        ],
      );
      return id;
    }

    /**
     * Execução com o gatilho dado. O índice `agent_run_waiting` admite uma só `waiting` por conversa:
     * `parked` a deixa fora da fila (`obsolete`) até `wake`.
     */
    async function run(conversationId: string, triggerId: string, runMode = mode, parked = false) {
      const id = randomUUID();
      await t.admin().query(
        `INSERT INTO agent_run (id, connection_id, conversation_id, trigger_message_id, seal, state, mode,
           due_at, created_at, updated_at)
         VALUES ($1, $2, $3, $4, 0, $7, $5, $6, $6, $6)`,
        [id, connectionId, conversationId, triggerId, runMode, later(-50_000), parked ? 'obsolete' : 'waiting'],
      );
      return id;
    }

    /** Entra na fila uma execução estacionada. */
    async function wake(id: string) {
      await t.admin().query("UPDATE agent_run SET state = 'waiting' WHERE id = $1", [id]);
      return id;
    }

    const conversationId = await conversation();
    const triggerId = await message(conversationId, {
      origin: options.origin,
      kind: options.kind,
      text: options.triggerText,
    });
    const runId = await run(conversationId, triggerId);

    /**
     * Mudança de regra como a 006 a fará: na transação que trava a conexão e incrementa
     * `rule_version`. Usa conexão própria, então bloqueia atrás de quem segura a trava.
     */
    async function mutate(apply: (sql: Sql) => Promise<void>) {
      const client = new pg.Client(connection);
      client.on('error', () => {});
      await client.connect();
      const sql: Sql = (text, values) => client.query(text, values);
      try {
        await client.query('BEGIN');
        await lockConnection(sql, connectionId);
        await apply(sql);
        await bumpRuleVersion(sql, connectionId);
        await client.query('COMMIT');
      } finally {
        await client.end();
      }
    }

    const state = async (id = runId) =>
      (await t.rows('SELECT state, reason, decision, draft_text FROM agent_run WHERE id = $1', [id]))[0] as {
        state: string;
        reason: string | null;
        decision: string | null;
        draft_text: string | null;
      };

    return {
      storage,
      linkName: session.name,
      accountId,
      connectionId,
      conversationId,
      triggerId,
      runId,
      number,
      owner: session.owner,
      access: session.access,
      mutate,
      state,
      conversation,
      message,
      run,
      wake,
    };
}

export function useAgent(prefix: string) {
  const t = useInbox(prefix);
  const scenario = (storage: PostgresStorage, options: ScenarioOptions = {}) =>
    buildScenario(t, storage, options);

  /** Quem muda: cada condição de FR-005 que pode mudar depois do gatilho. */
  const changes = (s: Scenario): Record<string, (sql: Sql) => Promise<void>> => ({
    manual: async (sql) => {
      await sql('INSERT INTO contact_mark (connection_id, number, created_at) VALUES ($1, $2, $3)', [
        s.connectionId,
        s.number,
        NOW,
      ]);
    },
    off: async (sql) => void (await sql('UPDATE agent SET enabled = false WHERE connection_id = $1', [s.connectionId])),
    paused: async (sql) =>
      void (await sql("UPDATE agent SET paused_reason = 'auth' WHERE connection_id = $1", [s.connectionId])),
    no_accept: async (sql) =>
      void (await sql('UPDATE agent SET accepted_version = NULL WHERE connection_id = $1', [s.connectionId])),
    no_token: async (sql) => void (await sql('DELETE FROM ai_credential WHERE account_id = $1', [s.accountId])),
    account_disabled: async (sql) =>
      void (await sql('UPDATE account SET active = false WHERE id = $1', [s.accountId])),
    not_linked: async (sql) =>
      void (await sql("UPDATE connection SET link_state = 'ending' WHERE id = $1", [s.connectionId])),
    sealed: async (sql) => void (await sql('UPDATE connection SET seal = seal + 1 WHERE id = $1', [s.connectionId])),
    out_of_window: async (sql) =>
      void (await sql('UPDATE agent SET windows = $2::jsonb WHERE connection_id = $1', [s.connectionId, NO_DAY])),
    before_activation: async (sql) =>
      void (await sql('UPDATE agent SET active_from = $2 WHERE connection_id = $1', [s.connectionId, NOW])),
    owner_replied: async (sql) => {
      await sql(
        `INSERT INTO message (id, connection_id, conversation_id, seal, external_id, at, origin, kind, text)
         VALUES ($1, $2, $3, 0, $4, $5, 'phone', 'text', 'resposta da dona')`,
        [randomUUID(), s.connectionId, s.conversationId, `ext-${randomUUID()}`, later(-30_000)],
      );
    },
  });

  /** Executor mínimo sobre o armazenamento: o que o executor da fase 3 fará, com contagem. */
  async function drive(
    s: Scenario,
    provider: CountingProvider,
    now: Date = NOW,
    between: {
      afterBegin?: () => Promise<void>;
      afterCall?: () => Promise<void>;
      afterFinish?: () => Promise<void>;
    } = {},
  ) {
    const gate = s.storage.agent.gate;
    const begin: BeginCallResult = await gate.beginCall(s.runId, now);
    if (begin.outcome !== 'call') return { begin };
    await between.afterBegin?.();
    const text = provider.call();
    await between.afterCall?.();
    const finish: FinishCallResult = await gate.finishCall(s.runId, { ok: true, text }, now);
    await between.afterFinish?.();
    if (finish.outcome !== 'proceed') return { begin, finish };
    const dispatch: BeginDispatchResult = await gate.beginDispatch(s.runId, now);
    return { begin, finish, dispatch };
  }

  /** Conexão vinculada com agente ligado e token, sem mensagens: o gatilho nasce da coleta (T012). */
  async function armed(storage: PostgresStorage, mode: 'approval' | 'automatic' = 'automatic', enabled = true) {
    const session = await t.linked(storage);
    const connectionId = (await t.rows('SELECT id FROM connection WHERE account_id = $1', [session.owner.id]))[0]
      ?.id as string;
    await t.admin().query(
      `INSERT INTO agent (connection_id, enabled, provider, model, mode, timezone, windows,
         accepted_version, accepted_at, active_from, rule_version, updated_at)
       VALUES ($1, $5, 'anthropic', 'modelo-sintetico', $2, 'UTC', $3::jsonb, 1, $4, $4, 0, $4)`,
      [connectionId, mode, ALL_DAY, NOW, enabled],
    );
    await t.admin().query(
      `INSERT INTO ai_credential (account_id, provider, secret, mask, created_at)
       VALUES ($1, 'anthropic', '\\x00', '••••0000', $2)`,
      [session.owner.id, NOW],
    );
    const runs = () =>
      t.rows('SELECT id, state, reason, trigger_message_id, due_at, mode FROM agent_run ORDER BY created_at, id');
    return { ...session, accountId: session.owner.id, connectionId, runs };
  }

  return { ...t, scenario, changes, drive, armed };
}
