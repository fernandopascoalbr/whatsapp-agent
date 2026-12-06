import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { findViolations, runCheckEnv } from '../scripts/check-env.mjs';

const mount = (source, target, extra = {}) => ({ type: 'volume', source, target, volume: {}, ...extra });

// Valores sintéticos: a conferência os identifica nas partes que podem recebê-los.
const POSTGRES = 'SENTINELA-postgres';
const APPDB = 'SENTINELA-appdb';
const AIKEY = 'SENTINELA-aikey';

/** Configuração sintética conforme o plan, no formato de `docker compose config --format json`. */
function valid() {
  return {
    services: {
      web: {
        build: { dockerfile: 'apps/web/Dockerfile', target: 'runtime' },
        ports: [{ host_ip: '127.0.0.1', target: 8080, published: '8080' }],
        networks: { edge: null },
      },
      backend: {
        build: { dockerfile: 'apps/backend/Dockerfile', target: 'runtime' },
        networks: { edge: null, integration: null, storage: null },
        volumes: [mount('backend_data', '/data', { read_only: true })],
        environment: { APP_DB_PASSWORD: APPDB, APP_DB_HOST: 'appdb', AI_TOKEN_KEY: AIKEY },
      },
      appdb: {
        build: { dockerfile: 'infra/appdb/Dockerfile' },
        networks: { storage: null },
        volumes: [mount('appdb_data', '/var/lib/postgresql/data')],
        environment: { APP_DB_PASSWORD: APPDB, POSTGRES_USER: 'appdb_admin' },
      },
      evolution: {
        build: { dockerfile: 'infra/evolution/Dockerfile' },
        entrypoint: null,
        command: null,
        networks: { integration: null, data: null },
        volumes: [mount('evolution_instances', '/evolution/instances')],
        environment: {
          AUTHENTICATION_EXPOSE_IN_FETCH_INSTANCES: 'false',
          SERVER_DISABLE_MANAGER: 'true',
          SERVER_DISABLE_DOCS: 'true',
          DATABASE_SAVE_DATA_INSTANCE: 'true',
          DATABASE_SAVE_DATA_NEW_MESSAGE: 'false',
          DATABASE_SAVE_MESSAGE_UPDATE: 'false',
          DATABASE_SAVE_DATA_CONTACTS: 'false',
          DATABASE_SAVE_DATA_CHATS: 'false',
          DATABASE_SAVE_DATA_LABELS: 'false',
          DATABASE_SAVE_DATA_HISTORIC: 'false',
          DATABASE_SAVE_IS_ON_WHATSAPP: 'false',
          CACHE_REDIS_ENABLED: 'false',
          CACHE_LOCAL_ENABLED: 'true',
          TELEMETRY_ENABLED: 'false',
          SENTRY_DSN: '',
          PROMETHEUS_METRICS: 'false',
          WEBHOOK_GLOBAL_ENABLED: 'false',
          WEBHOOK_EVENTS_ERRORS: 'false',
          RABBITMQ_ENABLED: 'false',
          SQS_ENABLED: 'false',
          KAFKA_ENABLED: 'false',
          NATS_ENABLED: 'false',
          PUSHER_ENABLED: 'false',
          WEBSOCKET_ENABLED: 'false',
          S3_ENABLED: 'false',
          CHATWOOT_ENABLED: 'false',
          TYPEBOT_ENABLED: 'false',
          OPENAI_ENABLED: 'false',
          DIFY_ENABLED: 'false',
          N8N_ENABLED: 'false',
          EVOAI_ENABLED: 'false',
          FLOWISE_ENABLED: 'false',
          LOG_LEVEL: 'ERROR,WARN',
          LOG_BAILEYS: 'fatal',
          CHECKPOINT_DISABLE: '1',
          NPM_CONFIG_UPDATE_NOTIFIER: 'false',
          DATABASE_CONNECTION_URI: `postgresql://evolution:${POSTGRES}@postgres:5432/evolution`,
        },
      },
      postgres: {
        image: 'postgres:17.12-alpine3.24',
        networks: { data: null },
        volumes: [mount('postgres_data', '/var/lib/postgresql/data')],
        environment: { POSTGRES_PASSWORD: POSTGRES },
      },
    },
    networks: { edge: {}, integration: {}, data: { internal: true }, storage: { internal: true } },
    volumes: { postgres_data: {}, evolution_instances: {}, backend_data: {}, appdb_data: {} },
  };
}

function violations(change) {
  const config = valid();
  change(config);
  return findViolations(config);
}

describe('check:env', () => {
  it('aprova a configuração conforme o plan', () => {
    assert.deepEqual(findViolations(valid()), []);
  });

  const cases = [
    ['porta em outra parte', (c) => (c.services.postgres.ports = [{ host_ip: '127.0.0.1', target: 5432 }]), /postgres/],
    ['porta em todas as interfaces', (c) => delete c.services.web.ports[0].host_ip, /web/],
    ['porta em 0.0.0.0', (c) => (c.services.web.ports[0].host_ip = '0.0.0.0'), /web/],
    ['segunda porta em web', (c) => c.services.web.ports.push({ host_ip: '127.0.0.1', target: 9 }), /web/],
    ['rede do host', (c) => (c.services.backend.network_mode = 'host'), /backend/],
    ['imagem sem versão', (c) => (c.services.postgres.image = 'postgres'), /postgres/],
    ['imagem latest', (c) => (c.services.postgres.image = 'postgres:latest'), /postgres/],
    ['parte fora do plan', (c) => (c.services.redis = { image: 'redis:8' }), /redis/],
    ['rede fora do plan', (c) => (c.networks.extra = {}), /extra/],
    ['rede data não interna', (c) => (c.networks.data = {}), /data/],
    ['parte em rede a mais', (c) => (c.services.backend.networks.data = null), /backend/],
    ['web alcançando a evolution', (c) => (c.services.web.networks.integration = null), /web/],
    ['web alcançando o banco', (c) => (c.services.web.networks.data = null), /web/],
    ['volume fora do plan', (c) => (c.volumes.outro = {}), /outro/],
    ['montagem do host', (c) => c.services.backend.volumes.push({ type: 'bind', source: '/x', target: '/x' }), /backend/],
    ['porta no appdb', (c) => (c.services.appdb.ports = [{ host_ip: '127.0.0.1', target: 5432 }]), /appdb/],
    ['rede storage não interna', (c) => (c.networks.storage = {}), /storage/],
    ['appdb ausente', (c) => delete c.services.appdb, /appdb/],
    ['volume do appdb ausente', (c) => delete c.volumes.appdb_data, /volumes/],
    ['backend_data com escrita', (c) => delete c.services.backend.volumes[0].read_only, /backend/],
    ['web alcançando o appdb', (c) => (c.services.web.networks.storage = null), /web: não pode compartilhar rede com appdb/],
    ['evolution alcançando o appdb', (c) => (c.services.evolution.networks.storage = null), /evolution: não pode compartilhar rede com appdb/],
    ['backend alcançando o postgres', (c) => (c.services.backend.networks.data = null), /backend: não pode compartilhar rede com postgres/],
    ['senha da integração no backend', (c) => (c.services.backend.environment.OUTRO = POSTGRES), /backend: não pode receber POSTGRES_PASSWORD/],
    ['senha da integração no appdb', (c) => (c.services.appdb.environment.POSTGRES_PASSWORD = POSTGRES), /appdb: não pode receber POSTGRES_PASSWORD/],
    ['senha do armazenamento na evolution', (c) => (c.services.evolution.environment.X = `a:${APPDB}@b`), /evolution: não pode receber APP_DB_PASSWORD/],
    ['senha do armazenamento no postgres', (c) => (c.services.postgres.environment.APP_DB_PASSWORD = APPDB), /postgres: não pode receber APP_DB_PASSWORD/],
    ['senha do armazenamento na web', (c) => (c.services.web.environment = { X: APPDB }), /web: não pode receber APP_DB_PASSWORD/],
    ['senha do armazenamento no build da web', (c) => (c.services.web.build.args = { X: APPDB }), /web: não pode receber APP_DB_PASSWORD/],
    ['appdb sem a senha do backend', (c) => delete c.services.appdb.environment.APP_DB_PASSWORD, /APP_DB_PASSWORD/],
    ['chave de IA na evolution', (c) => (c.services.evolution.environment.X = AIKEY), /evolution: não pode receber AI_TOKEN_KEY/],
    ['chave de IA na web', (c) => (c.services.web.environment = { AI_TOKEN_KEY: 'x' }), /web: não pode receber AI_TOKEN_KEY/],
    ['chave de IA no build da web', (c) => (c.services.web.build.args = { X: AIKEY }), /web: não pode receber AI_TOKEN_KEY/],
    ['chave de IA no appdb', (c) => (c.services.appdb.environment.X = AIKEY), /appdb: não pode receber AI_TOKEN_KEY/],
    ['backend sem a chave de IA', (c) => delete c.services.backend.environment.AI_TOKEN_KEY, /backend: sem AI_TOKEN_KEY/],
    ['filtro de log contornado', (c) => (c.services.evolution.entrypoint = ['node']), /evolution/],
    ['comando da evolution trocado', (c) => (c.services.evolution.command = ['x']), /evolution/],
    ['imagem da evolution sem o filtro', (c) => (c.services.evolution = { ...c.services.evolution, build: undefined, image: 'evoapicloud/evolution-api:v2.3.8' }), /evolution/],
  ];
  for (const [name, change, pattern] of cases) {
    it(`reprova: ${name}`, () => {
      const found = violations(change);
      assert.ok(found.length > 0);
      assert.match(found.join('\n'), pattern);
    });
  }

  it('nenhuma violação repete o valor de uma senha', () => {
    const found = violations((c) => (c.services.web.environment = { A: APPDB, B: POSTGRES }));
    assert.ok(found.length >= 2);
    assert.doesNotMatch(found.join('\n'), /SENTINELA/);
  });

  it('reprova cada chave de retenção ou telemetria diferente ou ausente', () => {
    for (const key of Object.keys(valid().services.evolution.environment)) {
      if (key.startsWith('LOG_') || key === 'DATABASE_CONNECTION_URI') continue;
      const changed = violations((c) => (c.services.evolution.environment[key] = 'outro'));
      assert.match(changed.join('\n'), new RegExp(key), key);
      const removed = violations((c) => delete c.services.evolution.environment[key]);
      assert.match(removed.join('\n'), new RegExp(key), key);
    }
  });

  it('confere o modo construído e, quando existir compose.dev.yaml, também o de desenvolvimento', async () => {
    for (const [devExists, expected] of [
      [false, 1],
      [true, 2],
    ]) {
      const calls = [];
      const code = await runCheckEnv({
        exec: async (args) => {
          calls.push(args.join(' '));
          return JSON.stringify(valid());
        },
        devExists,
        log: () => {},
      });
      assert.equal(code, 0);
      assert.equal(calls.length, expected);
      for (const call of calls) assert.match(call, /--env-file \.env\.example .*config --format json$/);
    }
  });

  it('sai diferente de 0 quando há violação ou o Docker falha', async () => {
    const bad = valid();
    bad.services.postgres.image = 'postgres';
    const options = { devExists: false, log: () => {} };
    assert.equal(await runCheckEnv({ ...options, exec: async () => JSON.stringify(bad) }), 1);
    assert.equal(
      await runCheckEnv({ ...options, exec: async () => Promise.reject(new Error('x')) }),
      1,
    );
  });
});
