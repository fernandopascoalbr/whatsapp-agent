// Token de acesso e chave do controle de tentativas: nenhum dos dois é guardado de forma legível.
import { createHmac, randomBytes } from 'node:crypto';
import { digest } from '../../shared/secrets.js';

const TOKEN_BYTES = 32;
/** Separa esta chave de qualquer outro uso do segredo do banco. */
const PURPOSE = 'login-attempt-name';

export const newToken = (): string => randomBytes(TOKEN_BYTES).toString('base64url');

/** Só o hash do token vai para o armazenamento. */
export const tokenHash = (token: string): Buffer => digest(token);

const hmac = (key: string | Buffer, value: string) =>
  createHmac('sha256', key).update(value).digest();

/**
 * Chave de um nome, exista ele ou não, sem diferenciar maiúsculas. Derivada de um segredo que fica
 * fora do armazenamento: trocá-lo apenas zera as contagens.
 */
export const attemptKey = (name: string, secret: string): Buffer =>
  hmac(hmac(secret, PURPOSE), name.toLowerCase());
