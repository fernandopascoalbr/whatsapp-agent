import { randomBytes } from 'node:crypto';

/** A sessão preservada da 003. O código nunca cria este nome. */
export const PRESERVED_LINK = 'operator';

/** Nome de um vínculo novo: aleatório, nunca reutilizado e nunca derivado de dado pessoal. */
export const newLinkName = (): string => `wa-${randomBytes(16).toString('hex')}`;
