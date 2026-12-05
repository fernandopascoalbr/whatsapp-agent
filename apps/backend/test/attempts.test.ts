// Regra pura do limite de tentativas (plan, "Limite de tentativas"; US1.7, US5.3 a US5.5, FR-008).
import { describe, expect, it } from 'vitest';
import { conclude, reserve } from '../src/features/accounts/attempts.js';
import type { AttemptState } from '../src/storage/index.js';

const START = Date.parse('2026-01-01T12:00:00.000Z');
const SECOND = 1000;
const MINUTE = 60 * SECOND;
/** Instante a partir do início, com relógio controlado pelo teste. */
const at = (offset: number) => new Date(START + offset);

/** O controle de um nome, como o armazenamento o guardaria. */
function control() {
  let state: AttemptState | undefined;
  return {
    get state() {
      return state;
    },
    reserve(offset: number) {
      const step = reserve(state, at(offset));
      state = step.state;
      return step.result;
    },
    conclude(reserved: number, success: boolean, offset = reserved) {
      const step = conclude(state, at(reserved), success, at(offset));
      state = step.state;
      return step.result;
    },
    fail(offset: number) {
      expect(this.reserve(offset)).toBe('reserved');
      return this.conclude(offset, false);
    },
  };
}

describe('reserva e conclusão', () => {
  it('reservar registra uma conferência pendente que vence em 60 s', () => {
    const name = control();
    expect(name.reserve(0)).toBe('reserved');
    expect(name.state).toEqual({
      failedAt: [],
      pendingAt: [at(0)],
      lockedUntil: null,
      expiresAt: at(MINUTE),
    });
  });

  it('sucesso sem outras pendências deixa o nome sem controle algum', () => {
    const name = control();
    name.reserve(0);
    expect(name.conclude(0, true)).toEqual({ limitReached: false });
    expect(name.state).toBeUndefined();
  });

  it('sucesso zera as falhas e preserva as outras pendências', () => {
    const name = control();
    for (const offset of [0, 1, 2, 3]) name.fail(offset);
    name.reserve(10);
    name.conclude(10, true);
    expect(name.state).toBeUndefined();

    name.fail(20);
    name.reserve(21);
    name.reserve(22);
    name.conclude(21, true);
    expect(name.state).toMatchObject({ failedAt: [], pendingAt: [at(22)] });
  });

  it('falha é registrada, perde o efeito em 15 min e libera a pendência', () => {
    const name = control();
    name.reserve(0);
    expect(name.conclude(0, false, 2 * SECOND)).toEqual({ limitReached: false });
    expect(name.state).toEqual({
      failedAt: [at(2 * SECOND)],
      pendingAt: [],
      lockedUntil: null,
      expiresAt: at(2 * SECOND + 15 * MINUTE),
    });
  });

  it('duas reservas no mesmo instante são concluídas uma de cada vez', () => {
    const name = control();
    name.reserve(0);
    name.reserve(0);
    name.conclude(0, false);
    expect(name.state?.pendingAt).toEqual([at(0)]);
    expect(name.state?.failedAt).toEqual([at(0)]);
  });
});

describe('bloqueio', () => {
  it('a quinta falha bloqueia por 15 min e é a única que atinge o limite', () => {
    const name = control();
    for (const offset of [0, 1, 2, 3]) expect(name.fail(offset)).toEqual({ limitReached: false });
    expect(name.state?.lockedUntil).toBeNull();
    expect(name.fail(4)).toEqual({ limitReached: true });
    expect(name.state?.lockedUntil).toEqual(at(4 + 15 * MINUTE));
    expect(name.state?.expiresAt).toEqual(at(4 + 15 * MINUTE));
    expect(name.reserve(5)).toBe('blocked');
  });

  it('a janela é deslizante: falhas com 15 min ou mais não contam', () => {
    const name = control();
    for (const minute of [0, 4, 8, 12]) name.fail(minute * MINUTE);
    // A primeira já saiu da janela: são quatro falhas, sem bloqueio.
    expect(name.fail(15 * MINUTE)).toEqual({ limitReached: false });
    expect(name.state?.lockedUntil).toBeNull();
    expect(name.state?.failedAt).toHaveLength(4);
    expect(name.fail(16 * MINUTE)).toEqual({ limitReached: true });
  });

  it('um milésimo antes de completar 15 min a falha ainda conta', () => {
    const name = control();
    for (const offset of [0, 1, 2, 3]) name.fail(offset);
    expect(name.fail(15 * MINUTE - 1)).toEqual({ limitReached: true });
  });

  it('tentativas durante o bloqueio são recusadas sem prolongá-lo', () => {
    const name = control();
    for (const offset of [0, 1, 2, 3, 4]) name.fail(offset);
    const until = name.state?.lockedUntil;
    for (const offset of [MINUTE, 10 * MINUTE, 15 * MINUTE + 3]) {
      expect(name.reserve(offset)).toBe('blocked');
      expect(name.state?.lockedUntil).toEqual(until);
      expect(name.state?.expiresAt).toEqual(until);
      expect(name.state?.pendingAt).toEqual([]);
    }
  });

  it('passado o prazo a contagem recomeça', () => {
    const name = control();
    for (const offset of [0, 1, 2, 3, 4]) name.fail(offset);
    const after = 4 + 15 * MINUTE;
    expect(name.reserve(after)).toBe('reserved');
    expect(name.state).toMatchObject({ failedAt: [], lockedUntil: null });
    expect(name.conclude(after, false)).toEqual({ limitReached: false });
    for (const offset of [1, 2, 3]) expect(name.fail(after + offset).limitReached).toBe(false);
    expect(name.fail(after + 4).limitReached).toBe(true);
  });

  it('falha concluída com o bloqueio em vigor não o prolonga nem sobra depois dele', () => {
    const name = control();
    name.reserve(0);
    // A primeira reserva venceu e cinco outras falharam antes de ela concluir.
    for (const offset of [61, 62, 63, 64, 65]) name.fail(offset * SECOND);
    const until = name.state?.lockedUntil;
    expect(name.conclude(0, false, 70 * SECOND)).toEqual({ limitReached: false });
    expect(name.state?.lockedUntil).toEqual(until);
    expect(name.reserve(65 * SECOND + 15 * MINUTE)).toBe('reserved');
    expect(name.state?.failedAt).toEqual([]);
  });

  it('sucesso atrasado não remove um bloqueio em vigor', () => {
    const name = control();
    name.reserve(0);
    for (const offset of [61, 62, 63, 64, 65]) name.fail(offset * SECOND);
    name.conclude(0, true, 70 * SECOND);
    expect(name.reserve(71 * SECOND)).toBe('blocked');
  });
});

describe('conferências simultâneas', () => {
  it('de 20 que chegam juntas somente 5 são reservadas, e o excedente não bloqueia', () => {
    const name = control();
    const results = Array.from({ length: 20 }, () => name.reserve(0));
    expect(results.filter((result) => result === 'reserved')).toHaveLength(5);
    expect(results.filter((result) => result === 'blocked')).toHaveLength(15);
    expect(name.state).toMatchObject({ failedAt: [], lockedUntil: null });
    expect(name.state?.pendingAt).toHaveLength(5);
  });

  it('pendências somam com as falhas', () => {
    const name = control();
    for (const offset of [0, 1, 2]) name.fail(offset);
    expect(name.reserve(10)).toBe('reserved');
    expect(name.reserve(11)).toBe('reserved');
    expect(name.reserve(12)).toBe('blocked');
    expect(name.state?.lockedUntil).toBeNull();
    // Um sucesso entre elas libera as próximas.
    name.conclude(10, true);
    expect(name.reserve(13)).toBe('reserved');
  });

  it('reserva não concluída deixa de contar em 60 s', () => {
    const name = control();
    for (let index = 0; index < 5; index += 1) name.reserve(0);
    expect(name.reserve(MINUTE - 1)).toBe('blocked');
    expect(name.reserve(MINUTE)).toBe('reserved');
    expect(name.state?.pendingAt).toEqual([at(MINUTE)]);
    expect(name.state?.failedAt).toEqual([]);
  });

  it('conclusão de reserva já vencida ainda registra a falha', () => {
    const name = control();
    name.reserve(0);
    name.conclude(0, false, 2 * MINUTE);
    expect(name.state?.failedAt).toEqual([at(2 * MINUTE)]);
  });
});

describe('expiração do controle', () => {
  it('expiresAt é o momento em que a linha perde todo efeito', () => {
    const name = control();
    name.fail(0);
    name.reserve(10 * MINUTE);
    expect(name.state?.expiresAt).toEqual(at(15 * MINUTE));
    name.reserve(15 * MINUTE - SECOND);
    expect(name.state?.expiresAt).toEqual(at(16 * MINUTE - SECOND));
  });

  it('não altera o estado recebido', () => {
    const state = reserve(undefined, at(0)).state as AttemptState;
    const copy = structuredClone(state);
    reserve(state, at(1));
    conclude(state, at(0), false, at(1));
    expect(state).toEqual(copy);
  });
});
