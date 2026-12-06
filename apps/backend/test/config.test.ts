import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from '../src/shared/config.js';

const SECRETS = ['EVOLUTION_API_KEY', 'WEBHOOK_SECRET', 'APP_DB_PASSWORD'] as const;
const REQUIRED = [...SECRETS, 'EVOLUTION_BASE_URL'] as const;

const VALID = {
  EVOLUTION_API_KEY: 'SENTINELA-evolution',
  WEBHOOK_SECRET: 'SENTINELA-webhook',
  APP_DB_PASSWORD: 'SENTINELA-appdb',
  EVOLUTION_BASE_URL: 'http://evolution:8080',
};

function failure(env: NodeJS.ProcessEnv): ConfigError {
  try {
    loadConfig(env);
  } catch (error) {
    expect(error).toBeInstanceOf(ConfigError);
    return error as ConfigError;
  }
  throw new Error('a configuração deveria ter sido recusada');
}

describe('configuração do backend', () => {
  it('lê os itens obrigatórios e usa /data como diretório padrão', () => {
    expect(loadConfig(VALID)).toEqual({
      evolutionApiKey: 'SENTINELA-evolution',
      webhookSecret: 'SENTINELA-webhook',
      evolutionBaseUrl: 'http://evolution:8080',
      dataDir: '/data',
      appDbPassword: 'SENTINELA-appdb',
      appDbHost: 'appdb',
      appDbPort: 5432,
    });
    expect(loadConfig({ ...VALID, DATA_DIR: '/tmp/x' }).dataDir).toBe('/tmp/x');
    expect(loadConfig({ ...VALID, DATA_DIR: '' }).dataDir).toBe('/data');
  });

  it('o endereço do armazenamento tem padrão e pode ser trocado', () => {
    const config = loadConfig({ ...VALID, APP_DB_HOST: '127.0.0.1', APP_DB_PORT: '5499' });
    expect([config.appDbHost, config.appDbPort]).toEqual(['127.0.0.1', 5499]);
    const empty = loadConfig({ ...VALID, APP_DB_HOST: '', APP_DB_PORT: '' });
    expect([empty.appDbHost, empty.appDbPort]).toEqual(['appdb', 5432]);
  });

  for (const name of REQUIRED) {
    it(`recusa ${name} ausente ou vazio, nomeando o item`, () => {
      for (const value of [undefined, '', '   ']) {
        const error = failure({ ...VALID, [name]: value });
        expect(error.items).toEqual([name]);
        expect(error.message).toContain(name);
        expect(error.message).not.toContain('SENTINELA');
      }
    });
  }

  for (const name of SECRETS) {
    it(`recusa ${name} com o valor de exemplo, sem exibi-lo`, () => {
      const error = failure({ ...VALID, [name]: 'CHANGE_ME_SENTINELA' });
      expect(error.items).toEqual([name]);
      expect(error.message).not.toContain('SENTINELA');
    });
  }

  it('AI_TOKEN_KEY opcional: válida é lida; ausente ou malformada fica indefinida e o backend sobe', () => {
    const key = 'ab'.repeat(32);
    expect(loadConfig({ ...VALID, AI_TOKEN_KEY: key }).aiTokenKey).toBe(key);
    for (const value of [undefined, '', 'SENTINELA-curta', 'zz'.repeat(32), 'ab'.repeat(31)]) {
      const config = loadConfig({ ...VALID, AI_TOKEN_KEY: value });
      expect(config.aiTokenKey).toBeUndefined();
      expect(JSON.stringify(config)).not.toContain('SENTINELA-curta');
    }
  });

  it('URLs dos provedores são opcionais', () => {
    const config = loadConfig({
      ...VALID,
      AI_ANTHROPIC_BASE_URL: 'http://fake-a:9000',
      AI_OPENAI_BASE_URL: '  ',
    });
    expect([config.anthropicBaseUrl, config.openaiBaseUrl]).toEqual(['http://fake-a:9000', undefined]);
  });

  it('um OPERATOR_SECRET que sobrou no ambiente é ignorado (FR-015)', () => {
    const config = loadConfig({ ...VALID, OPERATOR_SECRET: 'CHANGE_ME_x' });
    expect(Object.values(config)).not.toContain('CHANGE_ME_x');
  });

  it('nomeia todos os itens com problema de uma vez', () => {
    const error = failure({ WEBHOOK_SECRET: 'CHANGE_ME_x' });
    expect(error.items).toEqual([...REQUIRED]);
    for (const name of REQUIRED) expect(error.message).toContain(name);
  });
});
