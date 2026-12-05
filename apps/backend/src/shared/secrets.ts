import { createHash, timingSafeEqual } from 'node:crypto';

export const digest = (value: string) => createHash('sha256').update(value).digest();

/** Comparação em tempo constante; os hashes igualam os tamanhos e não revelam o do segredo. */
export const sameSecret = (given: string, expected: string): boolean =>
  timingSafeEqual(digest(given), digest(expected));
