// Limite de tentativas por nome, em regra pura: o relógio vem de fora e a atomicidade é do
// armazenamento (plan, "Limite de tentativas").

/** Máximo de senhas conferidas antes do bloqueio, contando as ainda em conferência. */
const LIMIT = 5;
const WINDOW_MS = 15 * 60_000;
const LOCK_MS = 15 * 60_000;
/** Reserva sem conclusão (queda do processo ou do armazenamento) deixa de valer. */
const PENDING_MS = 60_000;

export interface AttemptState {
  failedAt: Date[];
  pendingAt: Date[];
  lockedUntil: Date | null;
  /** Quando o controle perde todo efeito. */
  expiresAt: Date;
}

/** `state` ausente: não há o que guardar sobre o nome. */
interface Step<T> {
  state: AttemptState | undefined;
  result: T;
}

type Effects = Omit<AttemptState, 'expiresAt'>;

/** O que ainda vale em `now`. Bloqueio vencido recomeça a contagem. */
function current(state: AttemptState | undefined, now: number): Effects {
  const ended = state?.lockedUntil != null && state.lockedUntil.getTime() <= now;
  const recent = (list: Date[], span: number) => list.filter((at) => now - at.getTime() < span);
  return {
    failedAt: ended ? [] : recent(state?.failedAt ?? [], WINDOW_MS),
    pendingAt: recent(state?.pendingAt ?? [], PENDING_MS),
    lockedUntil: ended ? null : (state?.lockedUntil ?? null),
  };
}

function seal(effects: Effects): AttemptState | undefined {
  const ends = [
    ...effects.failedAt.map((at) => at.getTime() + WINDOW_MS),
    ...effects.pendingAt.map((at) => at.getTime() + PENDING_MS),
    ...(effects.lockedUntil ? [effects.lockedUntil.getTime()] : []),
  ];
  return ends.length === 0 ? undefined : { ...effects, expiresAt: new Date(Math.max(...ends)) };
}

/** Antes de conferir uma senha. `blocked`: não conferir; o prazo de um bloqueio não muda. */
export function reserve(state: AttemptState | undefined, now: Date): Step<'reserved' | 'blocked'> {
  const effects = current(state, now.getTime());
  const taken = effects.failedAt.length + effects.pendingAt.length;
  if (effects.lockedUntil || taken >= LIMIT) return { state: seal(effects), result: 'blocked' };
  const pendingAt = [...effects.pendingAt, now];
  return { state: seal({ ...effects, pendingAt }), result: 'reserved' };
}

/**
 * Depois de conferir a senha da reserva feita em `reservedAt`. `limitReached` só é verdadeiro para a
 * falha que inicia o bloqueio.
 */
export function conclude(
  state: AttemptState | undefined,
  reservedAt: Date,
  success: boolean,
  now: Date,
): Step<{ limitReached: boolean }> {
  const effects = current(state, now.getTime());
  const own = effects.pendingAt.findIndex((at) => at.getTime() === reservedAt.getTime());
  const pendingAt = effects.pendingAt.filter((_, index) => index !== own);
  const failedAt = success ? [] : [...effects.failedAt, now];
  const limitReached = !effects.lockedUntil && failedAt.length >= LIMIT;
  const lockedUntil = limitReached ? new Date(now.getTime() + LOCK_MS) : effects.lockedUntil;
  return { state: seal({ failedAt, pendingAt, lockedUntil }), result: { limitReached } };
}
