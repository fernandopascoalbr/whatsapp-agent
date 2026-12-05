/** Configuração sintética: os valores servem também de sentinelas contra vazamento. */
export const TEST_SECRETS = {
  OPERATOR_SECRET: 'SENTINELA-segredo-operador',
  EVOLUTION_API_KEY: 'SENTINELA-chave-evolution',
  WEBHOOK_SECRET: 'SENTINELA-segredo-webhook',
  APP_DB_PASSWORD: 'SENTINELA-senha-appdb',
};

export function testEnv(overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return {
    ...TEST_SECRETS,
    // Porta 9 (discard) em loopback: nada responde, e nenhum teste sai da máquina.
    EVOLUTION_BASE_URL: 'http://127.0.0.1:9',
    DATA_DIR: '/nao-usado',
    APP_DB_HOST: '127.0.0.1',
    APP_DB_PORT: '9',
    ...overrides,
  };
}
