import { DAY_MINUTES, MAX_RANGES, type Range } from './api';

/** Faixa em edição: horários como o texto digitado ("HH:MM"). */
export interface Draft {
  start: string;
  end: string;
}

export const formatMinutes = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** "HH:MM" de 00:00 a 24:00 em minutos; texto fora do formato não é horário. */
export function parseMinutes(text: string): number | undefined {
  const match = /^(\d{1,2}):(\d{2})$/.exec(text.trim());
  if (!match) return undefined;
  const total = Number(match[1]) * 60 + Number(match[2]);
  return Number(match[2]) < 60 && total <= DAY_MINUTES ? total : undefined;
}

export const toDrafts = (windows: Range[][]): Draft[][] =>
  windows.map((day) => day.map((r) => ({ start: formatMinutes(r.start), end: formatMinutes(r.end) })));

/** As mesmas regras do backend: sete dias, até 3 faixas, fim maior que início, sem sobreposição. */
export function toWindows(days: Draft[][]): Range[][] | undefined {
  if (days.length !== 7) return undefined;
  const result: Range[][] = [];
  for (const day of days) {
    if (day.length > MAX_RANGES) return undefined;
    const ranges: Range[] = [];
    for (const draft of day) {
      const start = parseMinutes(draft.start);
      const end = parseMinutes(draft.end);
      if (start === undefined || end === undefined || end <= start) return undefined;
      ranges.push({ start, end });
    }
    const sorted = [...ranges].sort((a, b) => a.start - b.start);
    for (let i = 1; i < sorted.length; i += 1) {
      if ((sorted[i] as Range).start < (sorted[i - 1] as Range).end) return undefined;
    }
    result.push(ranges);
  }
  return result;
}

export function validTimezone(timezone: string): boolean {
  if (timezone.length === 0 || timezone.length > 64) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}

export function timezones(): string[] {
  try {
    return Intl.supportedValuesOf('timeZone');
  } catch {
    return ['UTC'];
  }
}
