// Apoio das verificações reais (test:storage e test:environment). Só módulos do Node.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, statfsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { OPTIONAL_SECRETS, SECRETS } from '../scripts/preflight.mjs';

export const ROOT = fileURLToPath(new URL('../../', import.meta.url));

/** Abaixo disto nada é construído nem baixado (plan "Orçamento de disco"). */
export const MIN_FREE_BYTES = 1.5 * 1024 ** 3;

export function freeBytes(path = ROOT) {
  const { bavail, bsize } = statfsSync(path);
  return bavail * bsize;
}

/**
 * Executa um comando. Com `capture`, devolve a saída em vez de repassá-la; `onOutput` recebe cada
 * pedaço na hora em que chega; `input` vai para a entrada padrão, que sem ele fica fechada. Nunca
 * rejeita: o chamador decide pelo código de saída.
 */
export function run(
  command,
  args,
  { env = process.env, capture = false, cwd = ROOT, onOutput, input } = {},
) {
  return new Promise((resolve) => {
    const output = capture ? 'pipe' : 'inherit';
    const child = spawn(command, args, {
      cwd,
      env,
      stdio: [input === undefined ? 'ignore' : 'pipe', output, output],
    });
    // Um comando que termina sem ler a entrada não é erro daqui.
    child.stdin?.on('error', () => {});
    child.stdin?.end(input);
    const out = [];
    const err = [];
    const keep = (list) => (chunk) => {
      list.push(chunk);
      onOutput?.(chunk.toString());
    };
    child.stdout?.on('data', keep(out));
    child.stderr?.on('data', keep(err));
    const finish = (code) =>
      resolve({ code, stdout: Buffer.concat(out).toString(), stderr: Buffer.concat(err).toString() });
    child.on('error', () => finish(127));
    child.on('close', (code) => finish(code ?? 1));
  });
}

/** Nada fora destes projetos é criado ou removido por test:environment. */
export function assertVerifyProject(name) {
  if (!/^whatsapp-agent-verify(-[a-z0-9]+)*$/.test(name)) {
    throw new Error(`projeto compose fora do prefixo de verificação: ${name}`);
  }
}

const synthetic = () => randomBytes(24).toString('hex');

/** Partes cujas imagens o compose constrói e nomeia com o prefixo do projeto. */
const BUILT = ['web', 'backend', 'evolution', 'appdb'];

/**
 * Tudo o que um cenário usa: projeto compose próprio, `.env` sintético em diretório temporário,
 * porta própria e acesso ao Docker restrito a esse projeto. O `.env` do repositório não é tocado:
 * o shell prevalece sobre ele em todos os itens.
 */
export function createContext(name, { port, base = process.env, exec = run, log = console.log } = {}) {
  const project = `whatsapp-agent-verify-${name}`;
  assertVerifyProject(project);
  const folder = mkdtempSync(join(tmpdir(), `wa-verify-${name}-`));
  const envFile = join(folder, '.env');
  const secrets = Object.fromEntries(SECRETS.map((item) => [item, synthetic()]));
  secrets.AI_TOKEN_KEY = randomBytes(32).toString('hex');
  const known = new Set(Object.values(secrets));

  const env = Object.fromEntries(
    Object.entries(base).filter(([key]) => !key.startsWith('COMPOSE_')),
  );
  Object.assign(env, secrets, {
    WEB_PORT: String(port),
    COMPOSE_PROJECT_NAME: project,
    COMPOSE_ENV_FILES: envFile,
  });

  const writeEnvFile = (items = [...SECRETS, ...OPTIONAL_SECRETS, 'WEB_PORT']) =>
    writeFileSync(envFile, items.map((item) => `${item}=${env[item]}\n`).join(''), { mode: 0o600 });
  writeEnvFile();

  /** Remove todo valor de segredo, atual ou anterior, do que vai ser mostrado. */
  const redact = (text) =>
    [...known].reduce((result, value) => result.replaceAll(value, '***'), String(text));

  /** Nomes e senhas sintéticos das contas, que nenhum log pode citar. */
  const sensitive = new Set();
  const account = (label) => {
    const created = { name: `${label}-${randomBytes(6).toString('hex')}`, password: synthetic() };
    for (const value of Object.values(created)) {
      known.add(value);
      sensitive.add(value);
    }
    return created;
  };

  const images = BUILT.map((service) => `${project}-${service}`);
  /** Imagens já construídas pelo projeto: uma reconstrução lhes tira o nome. */
  const seen = new Set();

  const context = {
    name,
    project,
    folder,
    port,
    envFile,
    env,
    secrets,
    baseUrl: `http://127.0.0.1:${port}`,
    redact,
    writeEnvFile,
    sensitive,
    account,
    administrator: account('adm'),
    log: (line) => log(redact(`[${name}] ${line}`)),
    setSecret(item, value) {
      known.add(value);
      secrets[item] = value;
      env[item] = value;
      writeEnvFile();
    },
    /** Item que só versões antigas leem: entra no ambiente quando o cenário o grava no `.env`. */
    legacySecret(item) {
      const value = synthetic();
      known.add(value);
      secrets[item] = value;
      env[item] = value;
      return value;
    },
    exec: (command, args, options = {}) => exec(command, args, { env, capture: true, ...options }),
    docker: (args, options) => context.exec('docker', args, options),
    compose: (args, options) => context.docker(['compose', '-p', project, ...args], options),
    /** Guarda as imagens atuais do projeto, para removê-las mesmo depois de perderem o nome. */
    async trackImages() {
      for (const image of images) {
        const found = await context.docker(['image', 'inspect', '--format', '{{.Id}}', image]);
        if (found.code === 0) seen.add(found.stdout.trim());
      }
    },
    /** Remove contêineres, volumes e imagens deste projeto, e somente deles. */
    async cleanup() {
      delete env.COMPOSE_FILE;
      await context.trackImages();
      const down = await context.compose(['down', '--volumes', '--remove-orphans', '--rmi', 'local']);
      // O `--rmi` do compose não alcança todas; as com o nome do projeto saem uma a uma.
      for (const image of images) await context.docker(['image', 'rm', image]);
      // Sem nome algum, a imagem era só deste projeto; com outro nome, não é tocada.
      for (const id of seen) {
        const tags = await context.docker(['image', 'inspect', '--format', '{{len .RepoTags}}', id]);
        if (tags.code === 0 && tags.stdout.trim() === '0') await context.docker(['image', 'rm', id]);
      }
      const left = await context.docker(['images', '--quiet', '--filter', `reference=${project}-*`]);
      return down.code === 0 && left.stdout.trim() === '';
    },
    dispose: () => rmSync(folder, { recursive: true, force: true }),
  };
  return context;
}
