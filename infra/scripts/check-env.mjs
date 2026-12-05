// Confere o compose contra o plan: portas, redes, imagens, volumes e chaves de retenção e
// telemetria (research R3, R4 e R8). Usa .env.example: nenhum segredo real é lido.
import { execFile } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

const SERVICES = {
  web: { networks: ['edge'], volumes: [] },
  backend: { networks: ['edge', 'integration'], volumes: ['backend_data:/data'] },
  evolution: {
    networks: ['data', 'integration'],
    volumes: ['evolution_instances:/evolution/instances'],
  },
  postgres: { networks: ['data'], volumes: ['postgres_data:/var/lib/postgresql/data'] },
};
const NETWORKS = ['data', 'edge', 'integration'];
const VOLUMES = ['backend_data', 'evolution_instances', 'postgres_data'];

const disabled = [
  'DATABASE_SAVE_DATA_NEW_MESSAGE',
  'DATABASE_SAVE_MESSAGE_UPDATE',
  'DATABASE_SAVE_DATA_CONTACTS',
  'DATABASE_SAVE_DATA_CHATS',
  'DATABASE_SAVE_DATA_LABELS',
  'DATABASE_SAVE_DATA_HISTORIC',
  'DATABASE_SAVE_IS_ON_WHATSAPP',
  'AUTHENTICATION_EXPOSE_IN_FETCH_INSTANCES',
  'CACHE_REDIS_ENABLED',
  'TELEMETRY_ENABLED',
  'PROMETHEUS_METRICS',
  'WEBHOOK_GLOBAL_ENABLED',
  'WEBHOOK_EVENTS_ERRORS',
  'RABBITMQ_ENABLED',
  'SQS_ENABLED',
  'KAFKA_ENABLED',
  'NATS_ENABLED',
  'PUSHER_ENABLED',
  'WEBSOCKET_ENABLED',
  'S3_ENABLED',
  'CHATWOOT_ENABLED',
  'TYPEBOT_ENABLED',
  'OPENAI_ENABLED',
  'DIFY_ENABLED',
  'N8N_ENABLED',
  'EVOAI_ENABLED',
  'FLOWISE_ENABLED',
  'NPM_CONFIG_UPDATE_NOTIFIER',
];

const EVOLUTION_ENVIRONMENT = {
  ...Object.fromEntries(disabled.map((key) => [key, 'false'])),
  DATABASE_SAVE_DATA_INSTANCE: 'true',
  CACHE_LOCAL_ENABLED: 'true',
  SERVER_DISABLE_MANAGER: 'true',
  SERVER_DISABLE_DOCS: 'true',
  SENTRY_DSN: '',
  CHECKPOINT_DISABLE: '1',
};

const same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

function hasVersion(image) {
  const name = image.split('@')[0];
  const [, tag] = name.slice(name.lastIndexOf('/') + 1).split(':');
  return Boolean(tag) && tag !== 'latest';
}

export function findViolations(config) {
  const found = [];
  const services = config.services ?? {};

  if (!same(Object.keys(services), Object.keys(SERVICES))) {
    found.push(`partes diferentes do plan: ${Object.keys(services).join(', ')}`);
  }
  if (!same(Object.keys(config.networks ?? {}), NETWORKS)) {
    found.push(`redes diferentes do plan: ${Object.keys(config.networks ?? {}).join(', ')}`);
  }
  if (config.networks?.data?.internal !== true) found.push('a rede data deve ser interna');
  if (!same(Object.keys(config.volumes ?? {}), VOLUMES)) {
    found.push(`volumes diferentes do plan: ${Object.keys(config.volumes ?? {}).join(', ')}`);
  }

  for (const [name, service] of Object.entries(services)) {
    const ports = service.ports ?? [];
    if (name === 'web') {
      const [port] = ports;
      if (ports.length !== 1 || port.host_ip !== '127.0.0.1' || port.target !== 8080) {
        found.push('web: deve publicar somente a porta 8080 em 127.0.0.1');
      }
    } else if (ports.length > 0) {
      found.push(`${name}: não pode publicar porta no host`);
    }
    if (service.network_mode) found.push(`${name}: network_mode não é permitido`);
    if (service.image ? !hasVersion(service.image) : !service.build) {
      found.push(`${name}: imagem sem versão explícita`);
    }

    const expected = SERVICES[name];
    if (!expected) continue;
    if (!same(Object.keys(service.networks ?? {}), expected.networks)) {
      found.push(`${name}: redes diferentes do plan`);
    }
    const mounts = (service.volumes ?? []).map((volume) =>
      volume.type === 'volume' ? `${volume.source}:${volume.target}` : `${volume.type}:${volume.target}`,
    );
    if (!same(mounts, expected.volumes)) found.push(`${name}: volumes diferentes do plan`);
  }

  const webNetworks = Object.keys(services.web?.networks ?? {});
  for (const other of ['evolution', 'postgres']) {
    if (webNetworks.some((network) => network in (services[other]?.networks ?? {}))) {
      found.push(`web: não pode compartilhar rede com ${other}`);
    }
  }

  const evolution = services.evolution ?? {};
  if (
    evolution.build?.dockerfile !== 'infra/evolution/Dockerfile' ||
    evolution.entrypoint ||
    evolution.command
  ) {
    found.push('evolution: deve usar a imagem derivada sem trocar entrypoint ou comando');
  }
  for (const [key, value] of Object.entries(EVOLUTION_ENVIRONMENT)) {
    if (evolution.environment?.[key] !== value) {
      found.push(`evolution: ${key} diferente de research R3/R8`);
    }
  }
  return found;
}

async function compose(args) {
  const { stdout } = await promisify(execFile)('docker', args, {
    cwd: ROOT,
    maxBuffer: 16 * 1024 * 1024,
  });
  return stdout;
}

export async function runCheckEnv({
  exec = compose,
  devExists = existsSync(`${ROOT}compose.dev.yaml`),
  log = console.log,
} = {}) {
  const modes = [['execução construída', []]];
  if (devExists) {
    modes.push(['desenvolvimento', ['-f', 'compose.yaml', '-f', 'compose.dev.yaml']]);
  }
  let failed = false;
  for (const [mode, files] of modes) {
    let found;
    try {
      const args = ['compose', '--env-file', '.env.example', ...files, 'config', '--format', 'json'];
      found = findViolations(JSON.parse(await exec(args)));
    } catch {
      found = ['não foi possível ler a configuração com docker compose'];
    }
    failed ||= found.length > 0;
    log(`check:env (${mode}): ${found.length === 0 ? 'ok' : 'reprovado'}`);
    for (const violation of found) log(`  - ${violation}`);
  }
  return failed ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  process.exitCode = await runCheckEnv();
}
