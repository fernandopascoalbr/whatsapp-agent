import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { type Config, CONFIG } from './config.js';

export const SESSION_SECONDS = 8 * 60 * 60;

const digest = (value: string) => createHash('sha256').update(value).digest();

/** Comparação em tempo constante; os hashes igualam os tamanhos e não revelam o do segredo. */
export const sameSecret = (given: string, expected: string): boolean =>
  timingSafeEqual(digest(given), digest(expected));

/**
 * Acesso de operador, somente em memória: reiniciar o backend exige novo login. Os tokens são
 * guardados pelo hash.
 */
@Injectable()
export class Operator {
  private readonly sessions = new Map<string, number>();

  constructor(@Inject(CONFIG) private readonly config: Config) {}

  /** Devolve um token novo se o segredo conferir. */
  login(secret: unknown): string | undefined {
    if (typeof secret !== 'string') return undefined;
    if (!sameSecret(secret, this.config.operatorSecret)) return undefined;
    const now = Date.now();
    for (const [key, expiresAt] of this.sessions) {
      if (expiresAt <= now) this.sessions.delete(key);
    }
    const token = randomBytes(32).toString('base64url');
    this.sessions.set(this.key(token), now + SESSION_SECONDS * 1000);
    return token;
  }

  isActive(token: string | undefined): boolean {
    if (!token) return false;
    return (this.sessions.get(this.key(token)) ?? 0) > Date.now();
  }

  logout(token: string | undefined): void {
    if (token) this.sessions.delete(this.key(token));
  }

  private key(token: string): string {
    return digest(token).toString('base64url');
  }
}
