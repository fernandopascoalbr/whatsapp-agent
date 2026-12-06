// Regras de nome e senha, hash e chaves (data-model; FR-002, FR-003, FR-019). Dados sintéticos.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from '../src/features/accounts/passwords.js';
import { isLoginInput, isValidName, passwordProblem } from '../src/features/accounts/rules.js';
import { attemptKey, newToken, tokenHash } from '../src/features/accounts/tokens.js';

const PASSWORD = 'SENTINELA-senha-sintetica';
const NAME = 'sentinela.pessoa';

describe('nome de acesso', () => {
  it.each(['abc', 'A'.repeat(32), 'maria.s', 'a_b-c.9', '123'])('aceita %s', (name) => {
    expect(isValidName(name)).toBe(true);
  });

  it.each([
    'ab',
    'a'.repeat(33),
    'joão',
    'com espaco',
    'a@b.c',
    'abc\n',
    ' abc',
    '',
    undefined,
    null,
    123,
    ['abc'],
  ])('recusa %j', (name) => {
    expect(isValidName(name)).toBe(false);
  });
});

describe('senha', () => {
  it('aceita de 12 a 128 caracteres, quaisquer que sejam', () => {
    for (const password of ['x'.repeat(12), 'x'.repeat(128), ' '.repeat(12), 'ç ã \u0000 !?$😀 abc']) {
      expect(passwordProblem(password, NAME)).toBeUndefined();
    }
  });

  it.each(['', 'x'.repeat(11), 'x'.repeat(129), undefined, null, 123456789012])(
    'recusa o tamanho de %j',
    (password) => {
      expect(passwordProblem(password, NAME)).toBe('PASSWORD_LENGTH');
    },
  );

  it('conta pontos de código após NFC', () => {
    // 12 caracteres fora do plano básico ocupam 24 unidades UTF-16.
    expect(passwordProblem('😀'.repeat(12), NAME)).toBeUndefined();
    expect(passwordProblem('😀'.repeat(11), NAME)).toBe('PASSWORD_LENGTH');
    // 11 letras decompostas são 22 pontos de código antes do NFC e 11 depois.
    expect(passwordProblem('é'.repeat(11), NAME)).toBe('PASSWORD_LENGTH');
    expect(passwordProblem('é'.repeat(128), NAME)).toBeUndefined();
  });

  it('recusa senha igual ao nome, sem diferenciar maiúsculas', () => {
    expect(passwordProblem(NAME, NAME)).toBe('PASSWORD_EQUALS_NAME');
    expect(passwordProblem('Sentinela.PESSOA', NAME)).toBe('PASSWORD_EQUALS_NAME');
    expect(passwordProblem(`${NAME}1`, NAME)).toBeUndefined();
  });
});

describe('limites da entrada de login', () => {
  it('aceita nome de 1 a 32 e senha de 1 a 128, sem outras regras', () => {
    expect(isLoginInput('a', 'b')).toBe(true);
    expect(isLoginInput('não existe', 'x'.repeat(128))).toBe(true);
    expect(isLoginInput('a'.repeat(32), '😀'.repeat(128))).toBe(true);
  });

  it.each([
    ['', 'x'],
    ['a', ''],
    ['a'.repeat(33), 'x'],
    ['a', 'x'.repeat(129)],
    [undefined, 'x'],
    ['a', undefined],
    [1, 'x'],
    ['a', {}],
  ])('recusa %j e %j', (name, password) => {
    expect(isLoginInput(name, password)).toBe(false);
  });
});

describe('hash de senha', () => {
  const FORMAT = /^scrypt\$32768\$8\$1\$[A-Za-z0-9_-]{22}\$[A-Za-z0-9_-]{43}$/;

  it('tem o formato declarado, sem a senha, e verifica', async () => {
    const hash = await hashPassword(PASSWORD);
    expect(hash).toMatch(FORMAT);
    expect(hash).not.toContain('SENTINELA');
    expect(await verifyPassword(PASSWORD, hash)).toBe(true);
  });

  it('recusa outra senha, inclusive só com outra capitalização', async () => {
    const hash = await hashPassword(PASSWORD);
    expect(await verifyPassword(`${PASSWORD}x`, hash)).toBe(false);
    expect(await verifyPassword(PASSWORD.toLowerCase(), hash)).toBe(false);
    expect(await verifyPassword('', hash)).toBe(false);
  });

  it('usa um sal distinto a cada vez', async () => {
    const [first, second] = [await hashPassword(PASSWORD), await hashPassword(PASSWORD)];
    expect(first.split('$')[4]).not.toBe(second.split('$')[4]);
    expect(first.split('$')[5]).not.toBe(second.split('$')[5]);
  });

  it('normaliza em NFC ao gerar e ao verificar', async () => {
    const composed = 'sintética-é-senha';
    const decomposed = composed.normalize('NFD');
    expect(decomposed).not.toBe(composed);
    expect(await verifyPassword(decomposed, await hashPassword(composed))).toBe(true);
    expect(await verifyPassword(composed, await hashPassword(decomposed))).toBe(true);
  });

  it('sem hash (conta inexistente ou desativada) confere com custo equivalente e recusa', async () => {
    const hash = await hashPassword(PASSWORD);
    const timed = async (stored: string | undefined) => {
      const started = performance.now();
      expect(await verifyPassword('outra senha sintética', stored)).toBe(false);
      return performance.now() - started;
    };
    const real = await timed(hash);
    expect(await timed(undefined)).toBeGreaterThan(real / 4);
  });

  it.each(['', 'texto', 'scrypt$32768$8$1$sal', 'outro$32768$8$1$c2Fs$aGFzaA'])(
    'hash fora do formato (%j) nunca confere',
    async (stored) => {
      expect(await verifyPassword(PASSWORD, stored)).toBe(false);
    },
  );
});

describe('token de acesso', () => {
  it('tem 32 bytes aleatórios e é guardado pelo SHA-256', () => {
    const token = newToken();
    expect(Buffer.from(token, 'base64url')).toHaveLength(32);
    expect(newToken()).not.toBe(token);
    expect(tokenHash(token)).toEqual(createHash('sha256').update(token).digest());
    expect(tokenHash(token)).toHaveLength(32);
  });
});

describe('chave do controle de tentativas', () => {
  const SECRET = 'SENTINELA-senha-do-banco';

  it('é um HMAC de 32 bytes, que não é o hash do nome nem o contém', () => {
    const key = attemptKey(NAME, SECRET);
    expect(key).toHaveLength(32);
    expect(key).not.toEqual(createHash('sha256').update(NAME).digest());
    expect(key.toString('latin1')).not.toContain('sentinela');
  });

  it('não diferencia maiúsculas', () => {
    expect(attemptKey('SENTINELA.Pessoa', SECRET)).toEqual(attemptKey(NAME, SECRET));
  });

  it('muda com o nome e com a chave', () => {
    expect(attemptKey('outra', SECRET)).not.toEqual(attemptKey(NAME, SECRET));
    expect(attemptKey(NAME, 'outro segredo')).not.toEqual(attemptKey(NAME, SECRET));
  });
});
