import { randomBytes } from 'node:crypto';

/** A sessão preservada da 003. O código nunca cria este nome. */
export const PRESERVED_LINK = 'operator';

/** Nome de um vínculo novo: aleatório, nunca reutilizado e nunca derivado de dado pessoal. */
export const newLinkName = (): string => `wa-${randomBytes(16).toString('hex')}`;

const PLATFORM_NAME = /^wa-[0-9a-f]{32}$/;

/** Nome que a plataforma criou ou preservou: só estes podem ser removidos como resíduo. */
export const isPlatformName = (name: string): boolean =>
  name === PRESERVED_LINK || PLATFORM_NAME.test(name);
