// Registro somente de mensagens constantes (constitution II): nenhum dado de requisição, resposta,
// aviso ou exceção chega aqui, porque a função não aceita texto livre.
import type { ConfigError } from './config.js';

const MESSAGES = {
  started: 'backend: listening',
  stopping: 'backend: stopping',
  unexpectedError: 'backend: unexpected error',
  startFailed: 'backend: failed to start',
  storagePrepared: 'backend: storage prepared',
  storageUnreachable: 'backend: storage pending (unreachable)',
  storageCredentials: 'backend: storage pending (credentials refused)',
  storageNewerVersion: 'backend: storage pending (newer version)',
  storageLegacy: 'backend: storage pending (legacy notices unreadable)',
} as const;

export function log(message: keyof typeof MESSAGES): void {
  process.stdout.write(`${MESSAGES[message]}\n`);
}

/** A mensagem de `ConfigError` contém apenas nomes de itens de um conjunto fechado. */
export function logConfigError(error: ConfigError): void {
  process.stderr.write(`backend: ${error.message}\n`);
}

/** O número da etapa é uma constante do código-fonte. */
export function logStorageStepFailure(step: number): void {
  process.stdout.write(`backend: storage pending (step ${Number(step)} failed)\n`);
}
