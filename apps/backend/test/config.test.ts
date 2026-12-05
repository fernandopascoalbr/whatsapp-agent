import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from '../src/shared/config.js';

const SECRETS = ['OPERATOR_SECRET', 'EVOLUTION_API_KEY', 'WEBHOOK_SECRET'] as const;
const REQUIRED = [...SECRETS, 'EVOLUTION_BASE_URL'] as const;

const VALID = {
  OPERATOR_SECRET: 'SENTINELA-operador',
  EVOLUTION_API_KEY: 'SENTINELA-evolution',
  WEBHOOK_SECRET: 'SENTINELA-webhook',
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
      operatorSecret: 'SENTINELA-operador',
      evolutionApiKey: 'SENTINELA-evolution',
      webhookSecret: 'SENTINELA-webhook',
      evolutionBaseUrl: 'http://evolution:8080',
      dataDir: '/data',
    });
    expect(loadConfig({ ...VALID, DATA_DIR: '/tmp/x' }).dataDir).toBe('/tmp/x');
    expect(loadConfig({ ...VALID, DATA_DIR: '' }).dataDir).toBe('/data');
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

  it('nomeia todos os itens com problema de uma vez', () => {
    const error = failure({ WEBHOOK_SECRET: 'CHANGE_ME_x' });
    expect(error.items).toEqual([...REQUIRED]);
    for (const name of REQUIRED) expect(error.message).toContain(name);
  });
});
