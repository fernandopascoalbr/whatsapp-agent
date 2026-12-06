import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { runCheckSecrets } from '../scripts/check-secrets.mjs';

const SECRETS = {
  EVOLUTION_API_KEY: 'SENTINELA-evolution',
  WEBHOOK_SECRET: 'SENTINELA-webhook',
  POSTGRES_PASSWORD: 'SENTINELA-postgres',
  APP_DB_PASSWORD: 'SENTINELA-appdb',
};

const HTML = '/usr/share/nginx/html';

/** Ambiente falso: responde aos comandos `docker compose` que o script usa. */
function environment({ logs = {}, served = {}, envFiles = {}, fail } = {}) {
  const files = { [`${HTML}/index.html`]: '<html></html>', ...served };
  return async (args) => {
    const command = args.join(' ');
    if (fail && command.includes(fail)) throw new Error('SENTINELA-erro');
    let match = /^compose logs --no-color --no-log-prefix (\w+)$/.exec(command);
    if (match) return Buffer.from(logs[match[1]] ?? 'linha comum\n');
    if (command === `compose exec -T web find ${HTML} -type f`) {
      return Buffer.from(`${Object.keys(files).join('\n')}\n`);
    }
    match = /^compose exec -T web cat (.+)$/.exec(command);
    if (match) return Buffer.from(files[match[1]]);
    match = /^compose exec -T (web|backend) find (\S+) -name \.env\*$/.exec(command);
    if (match) return Buffer.from((envFiles[match[1]] ?? []).join('\n'));
    if (command === `compose exec -T web test -d ${HTML}`) return Buffer.alloc(0);
    throw new Error(`comando inesperado: ${command}`);
  };
}

async function run(options = {}, values = SECRETS) {
  const output = [];
  const code = await runCheckSecrets({
    exec: environment(options),
    values,
    log: (line) => output.push(line),
  });
  const text = output.join('\n');
  assert.doesNotMatch(text, /SENTINELA/, 'o script nunca imprime valores');
  return { code, text };
}

describe('check:secrets', () => {
  it('ambiente limpo → 0', async () => {
    assert.equal((await run()).code, 0);
  });

  for (const name of Object.keys(SECRETS)) {
    for (const service of ['web', 'backend', 'evolution', 'postgres', 'appdb']) {
      it(`${name} nos logs de ${service} → reprova citando nome e local`, async () => {
        const { code, text } = await run({ logs: { [service]: `x ${SECRETS[name]} y\n` } });
        assert.equal(code, 1);
        assert.match(text, new RegExp(`${name}.*logs de ${service}`));
      });
    }

    it(`${name} em arquivo servido pela web → reprova`, async () => {
      const served = { [`${HTML}/assets/app.js`]: `const a="${SECRETS[name]}"` };
      const { code, text } = await run({ served });
      assert.equal(code, 1);
      assert.match(text, new RegExp(`${name}.*assets/app\\.js`));
    });
  }

  it('AI_TOKEN_KEY definida é procurada nos logs e na web; ausente não bloqueia', async () => {
    const values = { ...SECRETS, AI_TOKEN_KEY: 'SENTINELA-aikey' };
    assert.equal((await run({}, values)).code, 0);
    const logs = await run({ logs: { backend: 'x SENTINELA-aikey y' } }, values);
    assert.equal(logs.code, 1);
    assert.match(logs.text, /AI_TOKEN_KEY.*logs de backend/);
    const served = { [`${HTML}/assets/app.js`]: 'SENTINELA-aikey' };
    const web = await run({ served }, values);
    assert.match(web.text, /AI_TOKEN_KEY.*assets\/app\.js/);
    assert.equal((await run({ logs: { backend: 'SENTINELA-aikey' } })).code, 0);
  });

  it('imagem de QR nos logs → reprova', async () => {
    const { code, text } = await run({ logs: { backend: 'data:image/png;base64,AAAA\n' } });
    assert.equal(code, 1);
    assert.match(text, /QR.*logs de backend/);
  });

  for (const [service, path] of [
    ['backend', '/app/apps/backend/.env'],
    ['web', `${HTML}/.env.local`],
  ]) {
    it(`arquivo ${path} em ${service} → reprova`, async () => {
      const { code, text } = await run({ envFiles: { [service]: [path] } });
      assert.equal(code, 1);
      assert.ok(text.includes(path));
    });
  }

  it('segredo ausente na configuração → não aprova sem ter procurado', async () => {
    const { code, text } = await run({}, { ...SECRETS, WEBHOOK_SECRET: '' });
    assert.equal(code, 1);
    assert.match(text, /WEBHOOK_SECRET/);
  });

  for (const fail of ['logs', 'exec -T web', 'exec -T backend']) {
    it(`falha em "docker compose ${fail}" → não aprova, sem repetir o erro`, async () => {
      assert.equal((await run({ fail })).code, 1);
    });
  }

  it('no modo de desenvolvimento procura na pasta servida pelo Vite, fora de node_modules', async () => {
    const calls = [];
    await runCheckSecrets({
      values: SECRETS,
      log: () => {},
      exec: async (args) => {
        const command = args.join(' ');
        calls.push(command);
        if (command.endsWith(`test -d ${HTML}`)) throw new Error('não existe');
        return Buffer.alloc(0);
      },
    });
    assert.ok(
      calls.includes('compose exec -T web find /app/apps/web -type f -not -path */node_modules/*'),
    );
  });
});
