/** Token de injeção da configuração. */
export const CONFIG = Symbol('config');

export interface Config {
  operatorSecret: string;
  evolutionApiKey: string;
  webhookSecret: string;
  evolutionBaseUrl: string;
  dataDir: string;
}

const SECRETS = ['OPERATOR_SECRET', 'EVOLUTION_API_KEY', 'WEBHOOK_SECRET'] as const;
const REQUIRED = [...SECRETS, 'EVOLUTION_BASE_URL'] as const;

export type ConfigItem = (typeof REQUIRED)[number];

/** Nomeia os itens com problema; valores nunca entram na mensagem. */
export class ConfigError extends Error {
  constructor(readonly items: ConfigItem[]) {
    super(`configuração ausente, vazia ou com o valor de exemplo: ${items.join(', ')}`);
    this.name = 'ConfigError';
  }
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const invalid = REQUIRED.filter((name) => {
    const value = env[name] ?? '';
    const isSecret = (SECRETS as readonly string[]).includes(name);
    return value.trim() === '' || (isSecret && value.startsWith('CHANGE_ME'));
  });
  if (invalid.length > 0) throw new ConfigError(invalid);

  const read = (name: ConfigItem) => env[name] as string;
  return {
    operatorSecret: read('OPERATOR_SECRET'),
    evolutionApiKey: read('EVOLUTION_API_KEY'),
    webhookSecret: read('WEBHOOK_SECRET'),
    evolutionBaseUrl: read('EVOLUTION_BASE_URL'),
    dataDir: env.DATA_DIR || '/data',
  };
}
