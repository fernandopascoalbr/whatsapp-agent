// Regras de entrada de contas (data-model; FR-002, FR-003).

export const NAME_PATTERN = /^[A-Za-z0-9._-]{3,32}$/;
const PASSWORD_MIN = 12;
const PASSWORD_MAX = 128;
const LOGIN_NAME_MAX = 32;

export type PasswordProblem = 'PASSWORD_LENGTH' | 'PASSWORD_EQUALS_NAME';

export const isValidName = (name: unknown): name is string =>
  typeof name === 'string' && NAME_PATTERN.test(name);

/** Pontos de código; interrompe a contagem de um texto muito além de qualquer limite. */
function codePoints(text: string, limit: number): number {
  const characters = text[Symbol.iterator]();
  let count = 0;
  while (count <= limit && !characters.next().done) count += 1;
  return count;
}

const within = (text: string, min: number, max: number) => {
  const count = codePoints(text, max);
  return count >= min && count <= max;
};

/** Regra violada por uma senha nova, inclusive a provisória. */
export function passwordProblem(password: unknown, name: string): PasswordProblem | undefined {
  if (typeof password !== 'string') return 'PASSWORD_LENGTH';
  const normalized = password.normalize('NFC');
  if (!within(normalized, PASSWORD_MIN, PASSWORD_MAX)) return 'PASSWORD_LENGTH';
  if (normalized.toLowerCase() === name.toLowerCase()) return 'PASSWORD_EQUALS_NAME';
  return undefined;
}

/** Limites do login: fora deles nada é conferido nem contado. */
export function isLoginInput(name: unknown, password: unknown): boolean {
  return (
    typeof name === 'string' &&
    typeof password === 'string' &&
    within(name, 1, LOGIN_NAME_MAX) &&
    within(password.normalize('NFC'), 1, PASSWORD_MAX)
  );
}
