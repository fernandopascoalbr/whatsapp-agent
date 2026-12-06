import { isValidTokenKey } from './token-cipher.js';

/** Token de injeção da configuração. */
export const CONFIG = Symbol('config');

export interface Config {
  evolutionApiKey: string;
  webhookSecret: string;
  evolutionBaseUrl: string;
  dataDir: string;
  appDbPassword: string;
  appDbHost: string;
  appDbPort: number;
  /** Chave de cifra dos tokens de IA; indefinida se ausente ou malformada (o backend sobe mesmo assim). */
  aiTokenKey?: string;
  anthropicBaseUrl?: string;
  openaiBaseUrl?: string;
}

const SECRETS = ['EVOLUTION_API_KEY', 'WEBHOOK_SECRET', 'APP_DB_PASSWORD'] as const;
const REQUIRED = [...SECRETS, 'EVOLUTION_BASE_URL'] as const;

export type ConfigItem = (typeof REQUIRED)[number];

/** Nomeia os itens com problema; valores nunca entram na mensagem. */
export class ConfigError extends Error {
  constructor(readonly items: ConfigItem[]) {
    super(`configuração ausente, vazia ou com o valor de exemplo: ${items.join(', ')}`);
    this.name = 'ConfigError';
  }
}

const optional = (value: string | undefined) => (value && value.trim() !== '' ? value.trim() : undefined);

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const invalid = REQUIRED.filter((name) => {
    const value = env[name] ?? '';
    const isSecret = (SECRETS as readonly string[]).includes(name);
    return value.trim() === '' || (isSecret && value.startsWith('CHANGE_ME'));
  });
  if (invalid.length > 0) throw new ConfigError(invalid);

  const read = (name: ConfigItem) => env[name] as string;
  return {
    evolutionApiKey: read('EVOLUTION_API_KEY'),
    webhookSecret: read('WEBHOOK_SECRET'),
    evolutionBaseUrl: read('EVOLUTION_BASE_URL'),
    dataDir: env.DATA_DIR || '/data',
    appDbPassword: read('APP_DB_PASSWORD'),
    appDbHost: env.APP_DB_HOST || 'appdb',
    appDbPort: Number(env.APP_DB_PORT || 5432),
    aiTokenKey: isValidTokenKey(env.AI_TOKEN_KEY) ? env.AI_TOKEN_KEY : undefined,
    anthropicBaseUrl: optional(env.AI_ANTHROPIC_BASE_URL),
    openaiBaseUrl: optional(env.AI_OPENAI_BASE_URL),
  };
}
