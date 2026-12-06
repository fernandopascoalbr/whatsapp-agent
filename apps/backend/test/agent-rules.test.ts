// Função pura de FR-005 (T008): uma condição por teste, janelas com fuso e horário de verão.
import { describe, expect, it } from 'vitest';
import { evaluate, insideWindow, isValidTimezone, parseWindows } from '../src/features/agent/rules.js';
import type { RuleSnapshot, WindowRange } from '../src/storage/agent.js';

const ALL_DAY: WindowRange[][] = Array.from({ length: 7 }, () => [{ start: 0, end: 1440 }]);
const NOW = new Date('2026-01-07T15:00:00.000Z');
const RUN = '11111111-1111-4111-8111-111111111111';

const snapshot = (changes: Partial<RuleSnapshot> = {}): RuleSnapshot => ({
  runId: RUN,
  now: NOW,
  agent: {
    enabled: true,
    pausedReason: null,
    accepted: true,
    hasToken: true,
    activeFrom: new Date('2026-01-01T00:00:00.000Z'),
    timezone: 'UTC',
    windows: ALL_DAY,
  },
  accountActive: true,
  linkState: 'linked',
  connectionSeal: 0,
  runSeal: 0,
  conversationKind: 'direct',
  manual: false,
  trigger: { at: new Date('2026-01-07T14:59:00.000Z'), kind: 'text', origin: 'received' },
  ownerMessagesAfter: [],
  counts: { conversation: 0, connection: 0 },
  ...changes,
});
const withAgent = (changes: Partial<NonNullable<RuleSnapshot['agent']>>) => {
  const base = snapshot().agent as NonNullable<RuleSnapshot['agent']>;
  return snapshot({ agent: { ...base, ...changes } });
};
const week = (day: number, ...ranges: WindowRange[]) =>
  Array.from({ length: 7 }, (_, index) => (index === day ? ranges : []));

describe('avaliação das regras (FR-005)', () => {
  it('tudo em ordem: ok', () => {
    expect(evaluate(snapshot())).toEqual({ ok: true });
  });

  const cases: [string, RuleSnapshot][] = [
    ['group', snapshot({ conversationKind: 'group' })],
    ['manual', snapshot({ manual: true })],
    ['off', snapshot({ agent: null })],
    ['off', withAgent({ enabled: false })],
    ['paused', withAgent({ pausedReason: 'auth' })],
    ['paused', withAgent({ pausedReason: 'token_unreadable' })],
    ['no_accept', withAgent({ accepted: false })],
    ['no_token', withAgent({ hasToken: false })],
    ['account_disabled', snapshot({ accountActive: false })],
    ['not_linked', snapshot({ linkState: 'ending' })],
    ['not_linked', snapshot({ linkState: null })],
    ['sealed', snapshot({ runSeal: 0, connectionSeal: 1 })],
    ['out_of_window', withAgent({ windows: week(1, { start: 0, end: 60 }) })],
    ['before_activation', withAgent({ activeFrom: new Date('2026-01-07T14:59:00.001Z') })],
    ['before_activation', withAgent({ activeFrom: null })],
    ['not_text', snapshot({ trigger: { at: NOW, kind: 'image', origin: 'received' } })],
    ['owner_replied', snapshot({ trigger: { at: NOW, kind: 'text', origin: 'phone' } })],
    ['owner_replied', snapshot({ trigger: { at: NOW, kind: 'text', origin: 'platform' } })],
    ['owner_replied', snapshot({ trigger: { at: NOW, kind: 'text', origin: 'agent' } })],
    ['owner_replied', snapshot({ ownerMessagesAfter: [{ sendKey: null }] })],
    ['owner_replied', snapshot({ ownerMessagesAfter: [{ sendKey: 'outra' }] })],
    ['limit', snapshot({ counts: { conversation: 6, connection: 0 } })],
    ['limit', snapshot({ counts: { conversation: 0, connection: 30 } })],
  ];
  it.each(cases)('motivo %s', (reason, input) => {
    expect(evaluate(input)).toEqual({ ok: false, reason });
  });

  it('o envio da própria execução não é resposta da dona', () => {
    expect(evaluate(snapshot({ ownerMessagesAfter: [{ sendKey: RUN }] }))).toEqual({ ok: true });
    expect(evaluate(snapshot({ ownerMessagesAfter: [{ sendKey: RUN }, { sendKey: null }] }))).toEqual({
      ok: false,
      reason: 'owner_replied',
    });
  });

  it('abaixo dos tetos passa; sem contagem o teto não se confere', () => {
    expect(evaluate(snapshot({ counts: { conversation: 5, connection: 29 } }))).toEqual({ ok: true });
    expect(evaluate(snapshot({ counts: null }))).toEqual({ ok: true });
  });

  it('com várias condições, vale o primeiro motivo da ordem', () => {
    const all = snapshot({
      conversationKind: 'group',
      manual: true,
      accountActive: false,
      counts: { conversation: 9, connection: 99 },
    });
    expect(evaluate(all)).toEqual({ ok: false, reason: 'group' });
    expect(evaluate(snapshot({ manual: true, accountActive: false }))).toEqual({
      ok: false,
      reason: 'manual',
    });
    expect(
      evaluate(snapshot({ accountActive: false, linkState: null, counts: { conversation: 9, connection: 0 } })),
    ).toEqual({ ok: false, reason: 'account_disabled' });
    expect(
      evaluate(
        snapshot({
          trigger: { at: NOW, kind: 'image', origin: 'phone' },
          counts: { conversation: 9, connection: 0 },
        }),
      ),
    ).toEqual({ ok: false, reason: 'not_text' });
  });
});

describe('janela de atendimento', () => {
  it('dia da semana no fuso, não em UTC', () => {
    // 2026-01-05 (segunda) 01:00 UTC ainda é domingo 22:00 em São Paulo.
    const at = new Date('2026-01-05T01:00:00.000Z');
    const sundayNight = week(0, { start: 21 * 60, end: 23 * 60 });
    expect(insideWindow(at, 'America/Sao_Paulo', sundayNight)).toBe(true);
    expect(insideWindow(at, 'UTC', sundayNight)).toBe(false);
  });

  it('início inclusivo, fim exclusivo e meia-noite', () => {
    const window = week(1, { start: 540, end: 1080 });
    expect(insideWindow(new Date('2026-01-05T08:59:00.000Z'), 'UTC', window)).toBe(false);
    expect(insideWindow(new Date('2026-01-05T09:00:00.000Z'), 'UTC', window)).toBe(true);
    expect(insideWindow(new Date('2026-01-05T17:59:00.000Z'), 'UTC', window)).toBe(true);
    expect(insideWindow(new Date('2026-01-05T18:00:00.000Z'), 'UTC', window)).toBe(false);
    const midnight = week(1, { start: 0, end: 1440 });
    expect(insideWindow(new Date('2026-01-05T00:00:00.000Z'), 'UTC', midnight)).toBe(true);
    expect(insideWindow(new Date('2026-01-05T23:59:00.000Z'), 'UTC', midnight)).toBe(true);
    expect(insideWindow(new Date('2026-01-06T00:00:00.000Z'), 'UTC', midnight)).toBe(false);
  });

  it('várias faixas no mesmo dia', () => {
    const window = week(3, { start: 60, end: 120 }, { start: 600, end: 660 });
    expect(insideWindow(new Date('2026-01-07T01:30:00.000Z'), 'UTC', window)).toBe(true);
    expect(insideWindow(new Date('2026-01-07T05:00:00.000Z'), 'UTC', window)).toBe(false);
    expect(insideWindow(new Date('2026-01-07T10:30:00.000Z'), 'UTC', window)).toBe(true);
  });

  it('horário de verão de São Paulo (2018-11-04, meia-noite vira 01:00)', () => {
    const sunday = week(0, { start: 0, end: 60 });
    const saturday = week(6, { start: 1380, end: 1440 });
    // 02:59 UTC ainda é sábado 23:59 (-03); 03:00 UTC já é domingo 01:00 (-02), fora de 00:00 a 01:00.
    expect(insideWindow(new Date('2018-11-04T02:59:00.000Z'), 'America/Sao_Paulo', saturday)).toBe(true);
    expect(insideWindow(new Date('2018-11-04T02:59:00.000Z'), 'America/Sao_Paulo', sunday)).toBe(false);
    expect(insideWindow(new Date('2018-11-04T03:00:00.000Z'), 'America/Sao_Paulo', sunday)).toBe(false);
    // Fim do verão (2018-02-18, 00:00 volta para 23:00 de sábado): a hora 23 de sábado ocorre duas vezes.
    expect(insideWindow(new Date('2018-02-18T01:30:00.000Z'), 'America/Sao_Paulo', saturday)).toBe(true);
    expect(insideWindow(new Date('2018-02-18T02:30:00.000Z'), 'America/Sao_Paulo', saturday)).toBe(true);
    expect(insideWindow(new Date('2018-02-18T03:00:00.000Z'), 'America/Sao_Paulo', sunday)).toBe(true);
  });

  it('horário de verão de Lisboa (2026-03-29, 01:00 UTC vira 02:00 local)', () => {
    const midnight = week(0, { start: 0, end: 60 });
    const early = week(0, { start: 60, end: 120 });
    const later = week(0, { start: 120, end: 180 });
    expect(insideWindow(new Date('2026-03-29T00:30:00.000Z'), 'Europe/Lisbon', midnight)).toBe(true);
    expect(insideWindow(new Date('2026-03-29T00:59:00.000Z'), 'Europe/Lisbon', early)).toBe(false);
    expect(insideWindow(new Date('2026-03-29T01:00:00.000Z'), 'Europe/Lisbon', early)).toBe(false);
    expect(insideWindow(new Date('2026-03-29T01:00:00.000Z'), 'Europe/Lisbon', later)).toBe(true);
    // Fim do verão (2026-10-25, 01:00 UTC volta para 01:00 local).
    expect(insideWindow(new Date('2026-10-25T00:30:00.000Z'), 'Europe/Lisbon', early)).toBe(true);
    expect(insideWindow(new Date('2026-10-25T01:30:00.000Z'), 'Europe/Lisbon', early)).toBe(true);
    expect(insideWindow(new Date('2026-10-25T02:00:00.000Z'), 'Europe/Lisbon', early)).toBe(false);
  });

  it('faixas, dias e fuso inválidos fecham a janela', () => {
    const at = new Date('2026-01-07T10:00:00.000Z');
    const bad: unknown[] = [
      null,
      [],
      week(3, { start: 600, end: 600 }),
      week(3, { start: 700, end: 600 }),
      week(3, { start: -1, end: 600 }),
      week(3, { start: 0, end: 1441 }),
      week(3, { start: 0.5, end: 600 }),
      week(3, { start: 0, end: 700 }, { start: 600, end: 800 }),
      week(3, { start: 0, end: 10 }, { start: 20, end: 30 }, { start: 40, end: 50 }, { start: 60, end: 70 }),
      week(3, { start: '0', end: 1440 } as never),
      [...ALL_DAY, []],
    ];
    for (const windows of bad) expect(insideWindow(at, 'UTC', windows)).toBe(false);
    expect(insideWindow(at, 'Nao/Existe', ALL_DAY)).toBe(false);
    expect(insideWindow(at, '', ALL_DAY)).toBe(false);
  });

  it('faixas encostadas são válidas; validação do fuso', () => {
    expect(parseWindows(week(0, { start: 0, end: 60 }, { start: 60, end: 120 }))).toBeDefined();
    expect(parseWindows(ALL_DAY)).toHaveLength(7);
    expect(isValidTimezone('America/Sao_Paulo')).toBe(true);
    expect(isValidTimezone('Europe/Lisbon')).toBe(true);
    expect(isValidTimezone('Nao/Existe')).toBe(false);
    expect(isValidTimezone('a'.repeat(65))).toBe(false);
  });
});
