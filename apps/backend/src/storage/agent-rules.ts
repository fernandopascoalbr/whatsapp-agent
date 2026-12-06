/**
 * Avaliação pura de FR-005 (plan, "Serializador"): recebe o instantâneo lido sob a trava e devolve
 * `ok` ou o primeiro motivo, na ordem do data-model. Sem relógio próprio, sem banco, sem efeito.
 * Mora no armazenamento porque o serializador a chama (a direção das dependências proíbe o inverso);
 * `features/agent/rules.ts` a expõe à aplicação.
 */
import {
  LIMIT_PER_CONNECTION,
  LIMIT_PER_CONVERSATION,
  type RuleReason,
  type RuleSnapshot,
  type WindowRange,
} from './agent.js';

export type Evaluation = { ok: true } | { ok: false; reason: RuleReason };

const DAY_MINUTES = 1440;
const MAX_RANGES = 3;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(timezone: string): Intl.DateTimeFormat | undefined {
  const known = formatters.get(timezone);
  if (known) return known;
  try {
    const created = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    formatters.set(timezone, created);
    return created;
  } catch {
    return undefined;
  }
}

/** Fuso aceito pelo `Intl` (o mesmo critério da validação da configuração). */
export const isValidTimezone = (timezone: string): boolean =>
  timezone.length > 0 && timezone.length <= 64 && formatter(timezone) !== undefined;

/** Sete dias, até 3 faixas por dia, fim maior que início, dentro de 0 a 1.440, sem sobreposição. */
export function parseWindows(value: unknown): WindowRange[][] | undefined {
  if (!Array.isArray(value) || value.length !== 7) return undefined;
  const days: WindowRange[][] = [];
  for (const day of value as unknown[]) {
    if (!Array.isArray(day) || day.length > MAX_RANGES) return undefined;
    const ranges: WindowRange[] = [];
    for (const range of day as unknown[]) {
      const { start, end } = (range ?? {}) as { start?: unknown; end?: unknown };
      if (
        typeof start !== 'number' ||
        typeof end !== 'number' ||
        !Number.isInteger(start) ||
        !Number.isInteger(end) ||
        start < 0 ||
        end > DAY_MINUTES ||
        end <= start
      ) {
        return undefined;
      }
      ranges.push({ start, end });
    }
    const sorted = [...ranges].sort((a, b) => a.start - b.start);
    for (let i = 1; i < sorted.length; i += 1) {
      if ((sorted[i] as WindowRange).start < (sorted[i - 1] as WindowRange).end) return undefined;
    }
    days.push(ranges);
  }
  return days;
}

/** Dentro da janela no fuso, com horário de verão; qualquer dado inválido fecha (fora da janela). */
export function insideWindow(now: Date, timezone: string, windows: unknown): boolean {
  const days = parseWindows(windows);
  const format = formatter(timezone);
  if (!days || !format) return false;
  const parts = format.formatToParts(now);
  const weekday = WEEKDAYS.indexOf(parts.find((part) => part.type === 'weekday')?.value ?? '');
  const hour = Number(parts.find((part) => part.type === 'hour')?.value);
  const minute = Number(parts.find((part) => part.type === 'minute')?.value);
  if (weekday < 0 || !Number.isInteger(hour) || !Number.isInteger(minute)) return false;
  const at = hour * 60 + minute;
  return (days[weekday] ?? []).some((range) => at >= range.start && at < range.end);
}

const stop = (reason: RuleReason): Evaluation => ({ ok: false, reason });

export function evaluate(s: RuleSnapshot): Evaluation {
  if (s.conversationKind === 'group') return stop('group');
  if (s.manual) return stop('manual');
  const agent = s.agent;
  if (!agent || !agent.enabled) return stop('off');
  if (agent.pausedReason !== null) return stop('paused');
  if (!agent.accepted) return stop('no_accept');
  if (!agent.hasToken) return stop('no_token');
  if (!s.accountActive) return stop('account_disabled');
  if (s.linkState !== 'linked') return stop('not_linked');
  if (s.runSeal !== s.connectionSeal) return stop('sealed');
  if (!insideWindow(s.now, agent.timezone, agent.windows)) return stop('out_of_window');
  if (agent.activeFrom === null || s.trigger.at < agent.activeFrom) return stop('before_activation');
  if (s.trigger.kind !== 'text') return stop('not_text');
  // Gatilho que não veio do contato (celular, plataforma ou agente) nunca é respondido.
  if (s.trigger.origin !== 'received') return stop('owner_replied');
  if (s.ownerMessagesAfter.some((message) => message.sendKey !== s.runId)) return stop('owner_replied');
  if (
    s.counts &&
    (s.counts.conversation >= LIMIT_PER_CONVERSATION || s.counts.connection >= LIMIT_PER_CONNECTION)
  ) {
    return stop('limit');
  }
  return { ok: true };
}
