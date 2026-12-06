import { describe, expect, it } from 'vitest';
import { TokenCipherError, createTokenCipher, maskToken } from '../src/shared/token-cipher.js';

const KEY = 'a1'.repeat(32);
const OTHER_KEY = 'b2'.repeat(32);
const TOKEN = 'SENTINELA-token-0123456789';
const ACCOUNT = '11111111-1111-4111-8111-111111111111';
const OTHER_ACCOUNT = '22222222-2222-4222-8222-222222222222';

function failure(fn: () => unknown): TokenCipherError {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(TokenCipherError);
    return error as TokenCipherError;
  }
  throw new Error('deveria ter falhado');
}

describe('cifra do token', () => {
  const cipher = createTokenCipher(KEY);

  it('ida e volta', () => {
    const sealed = cipher.seal(TOKEN, ACCOUNT, 'anthropic');
    expect(sealed[0]).toBe(1);
    expect(sealed.includes(Buffer.from(TOKEN))).toBe(false);
    expect(cipher.open(sealed, ACCOUNT, 'anthropic')).toBe(TOKEN);
  });

  it('chave diferente não abre', () => {
    const sealed = cipher.seal(TOKEN, ACCOUNT, 'openai');
    expect(failure(() => createTokenCipher(OTHER_KEY).open(sealed, ACCOUNT, 'openai')).message).toBe(
      'token_unreadable',
    );
  });

  it('outra conta ou outro provedor não abre', () => {
    const sealed = cipher.seal(TOKEN, ACCOUNT, 'openai');
    failure(() => cipher.open(sealed, OTHER_ACCOUNT, 'openai'));
    failure(() => cipher.open(sealed, ACCOUNT, 'anthropic'));
  });

  it('byte adulterado em qualquer região não abre', () => {
    const sealed = cipher.seal(TOKEN, ACCOUNT, 'openai');
    for (const index of [1, 13, 29, sealed.length - 1]) {
      const copy = Buffer.from(sealed);
      copy[index] = copy[index]! ^ 1;
      failure(() => cipher.open(copy, ACCOUNT, 'openai'));
    }
    failure(() => cipher.open(sealed.subarray(0, 20), ACCOUNT, 'openai'));
    const wrongVersion = Buffer.from(sealed);
    wrongVersion[0] = 2;
    failure(() => cipher.open(wrongVersion, ACCOUNT, 'openai'));
  });

  it('nonce diferente a cada chamada', () => {
    const a = cipher.seal(TOKEN, ACCOUNT, 'openai');
    const b = cipher.seal(TOKEN, ACCOUNT, 'openai');
    expect(a.subarray(1, 13).equals(b.subarray(1, 13))).toBe(false);
    expect(a.equals(b)).toBe(false);
  });

  it('chave de tamanho ou formato inválido é recusada sem eco', () => {
    for (const bad of ['', 'abc', 'g'.repeat(64), 'a'.repeat(63), 'a'.repeat(66)]) {
      const error = failure(() => createTokenCipher(bad));
      expect(error.message).toBe('invalid_key');
      expect(error.message).not.toContain(bad || 'zzz');
    }
  });

  it('erro constante, sem texto da biblioteca nem do token', () => {
    const sealed = cipher.seal(TOKEN, ACCOUNT, 'openai');
    sealed[sealed.length - 1] = sealed[sealed.length - 1]! ^ 1;
    const error = failure(() => cipher.open(sealed, ACCOUNT, 'openai'));
    expect(error.message).toBe('token_unreadable');
    expect(error.cause).toBeUndefined();
    expect(JSON.stringify(error)).not.toContain(TOKEN);
  });

  it('máscara com os 4 últimos caracteres', () => {
    expect(maskToken(TOKEN)).toBe('••••6789');
    expect(maskToken('abc')).toBe('••••');
    expect(maskToken(TOKEN)).not.toContain('SENTINELA');
  });
});
