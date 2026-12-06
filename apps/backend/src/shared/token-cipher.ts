import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const VERSION = 1;
const NONCE = 12;
const TAG = 16;

/** Erro constante: nunca carrega texto da biblioteca, do token ou da chave. */
export class TokenCipherError extends Error {
  constructor(readonly code: 'invalid_key' | 'token_unreadable') {
    super(code);
    this.name = 'TokenCipherError';
  }
}

export interface TokenCipher {
  /** Formato `v1 | nonce(12) | tag(16) | texto cifrado`; dado autenticado `account_id|provedor`. */
  seal(token: string, accountId: string, provider: string): Buffer;
  open(sealed: Buffer, accountId: string, provider: string): string;
}

/** `AI_TOKEN_KEY`: 64 caracteres hexadecimais (32 bytes). */
export function isValidTokenKey(value: string | undefined): value is string {
  return typeof value === 'string' && /^[0-9a-fA-F]{64}$/.test(value);
}

export function createTokenCipher(keyHex: string): TokenCipher {
  if (!isValidTokenKey(keyHex)) throw new TokenCipherError('invalid_key');
  const key = Buffer.from(keyHex, 'hex');
  const aad = (accountId: string, provider: string) => Buffer.from(`${accountId}|${provider}`);
  return {
    seal(token, accountId, provider) {
      const nonce = randomBytes(NONCE);
      const cipher = createCipheriv('aes-256-gcm', key, nonce);
      cipher.setAAD(aad(accountId, provider));
      const body = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
      return Buffer.concat([Buffer.from([VERSION]), nonce, cipher.getAuthTag(), body]);
    },
    open(sealed, accountId, provider) {
      try {
        if (sealed.length < 1 + NONCE + TAG || sealed[0] !== VERSION) throw new Error();
        const nonce = sealed.subarray(1, 1 + NONCE);
        const tag = sealed.subarray(1 + NONCE, 1 + NONCE + TAG);
        const decipher = createDecipheriv('aes-256-gcm', key, nonce);
        decipher.setAAD(aad(accountId, provider));
        decipher.setAuthTag(tag);
        const body = sealed.subarray(1 + NONCE + TAG);
        return Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8');
      } catch {
        throw new TokenCipherError('token_unreadable');
      }
    },
  };
}

/** Máscara gravada ao salvar: `••••` + 4 últimos caracteres (nada se o token for curto). */
export function maskToken(token: string): string {
  return token.length > 4 ? `••••${token.slice(-4)}` : '••••';
}
