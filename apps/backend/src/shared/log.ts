// Registro somente de mensagens constantes (constitution II): nenhum dado de requisição, resposta,
// aviso ou exceção chega aqui, porque a função não aceita texto livre.
import type { ConfigError } from './config.js';

const MESSAGES = {
  started: 'backend: listening',
  stopping: 'backend: stopping',
  unexpectedError: 'backend: unexpected error',
  startFailed: 'backend: failed to start',
} as const;

export function log(message: keyof typeof MESSAGES): void {
  process.stdout.write(`${MESSAGES[message]}\n`);
}

/** A mensagem de `ConfigError` contém apenas nomes de itens de um conjunto fechado. */
export function logConfigError(error: ConfigError): void {
  process.stderr.write(`backend: ${error.message}\n`);
}
