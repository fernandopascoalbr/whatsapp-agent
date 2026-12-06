// A base de test:environment, sem Docker: o que ela nunca pode fazer com a máquina e com os segredos.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { dirname } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

import { runEnvironment, SCENARIOS, select } from '../verify/environment.mjs';
import { assertVerifyProject, createContext, MIN_FREE_BYTES, run } from '../verify/lib.mjs';
import {
  createAdministrator,
  expectCleanLogs,
  login,
  operatorLogin,
  recoverAdministrator,
} from '../verify/scenarios/common.mjs';
import { SECRETS } from '../scripts/preflight.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const verify = fileURLToPath(new URL('../verify/', import.meta.url));

/** Docker falso: registra cada chamada com o ambiente que ela receberia. */
function fakeDocker(answers = () => undefined) {
  const calls = [];
  const exec = async (command, args, options = {}) => {
    calls.push({ line: `${command} ${args.join(' ')}`, env: options.env });
    return { code: 0, stdout: '', stderr: '', ...answers(args) };
  };
  return { calls, exec };
}

function harness({ run = async () => {}, free = MIN_FREE_BYTES * 2, answers } = {}) {
  const docker = fakeDocker(answers);
  const output = [];
  const contexts = [];
  return {
    ...docker,
    output,
    contexts,
    options: {
      exec: docker.exec,
      free: () => free,
      log: (line) => output.push(line),
      load: async (name) => async (context) => {
        contexts.push(context);
        await run(context, name);
      },
    },
  };
}

describe('seleção de cenários', () => {
  it('os cenários do contrato', () => {
    assert.deepEqual(SCENARIOS, [
      'atualizacao',
      'atualizacao-002',
      'atualizacao-003',
      'atualizacao-004',
      'atualizacao-005',
      'novo',
      'indisponibilidade',
      'prazo',
      'credencial',
      'conexoes',
      'caixa-de-entrada',
      'agente',
    ]);
  });

  it('sem argumentos roda todos; com argumentos, só os pedidos', () => {
    assert.deepEqual(select([]), SCENARIOS);
    assert.deepEqual(select(['prazo', 'novo']), ['prazo', 'novo']);
    assert.deepEqual(select(['--', 'novo']), ['novo']);
  });

  it('cenário desconhecido: mostra o uso e não toca em nada', async () => {
    const { calls, output, options } = harness();
    assert.equal(await runEnvironment(['apagar'], options), 2);
    assert.deepEqual(calls, []);
    assert.match(output.join('\n'), /uso: environment\.mjs/);
  });

});

describe('arquivos dos cenários', () => {
  it('todo cenário tem o próprio arquivo, que exporta a função', async () => {
    const files = readdirSync(`${verify}scenarios`);
    assert.deepEqual(files.sort(), [...SCENARIOS, 'common'].map((name) => `${name}.mjs`).sort());
    for (const name of SCENARIOS) {
      const scenario = await import(`../verify/scenarios/${name}.mjs`);
      assert.equal(typeof scenario.default, 'function', name);
    }
  });
});

describe('proteções da máquina', () => {
  it('só aceita projetos whatsapp-agent-verify*', () => {
    for (const name of ['whatsapp-agent', 'whatsapp-agent-002', 'whatsapp-agent-verifyx', 'x']) {
      assert.throws(() => assertVerifyProject(name), name);
    }
    for (const name of ['whatsapp-agent-verify', 'whatsapp-agent-verify-novo']) {
      assert.doesNotThrow(() => assertVerifyProject(name));
    }
  });

  it('menos de 1,5 GB livres: nada é executado', async () => {
    assert.equal(MIN_FREE_BYTES, 1.5 * 1024 ** 3);
    const { calls, contexts, output, options } = harness({ free: MIN_FREE_BYTES - 1 });
    assert.equal(await runEnvironment(['novo'], options), 1);
    assert.deepEqual(calls, []);
    assert.equal(contexts.length, 0);
    assert.match(output.join('\n'), /disco/);
  });

  it('cada cenário tem projeto, porta, segredos e .env próprios, fora do repositório', async () => {
    const seen = [];
    const { options, contexts } = harness({
      run: async (context) => {
        const file = parseEnv(readFileSync(context.envFile, 'utf8'));
        seen.push({ file, folder: dirname(context.envFile) });
        assert.ok(!context.envFile.startsWith(root));
        assert.equal(context.env.COMPOSE_PROJECT_NAME, context.project);
        assert.equal(context.env.COMPOSE_ENV_FILES, context.envFile);
        for (const name of [...SECRETS, 'WEB_PORT']) {
          assert.equal(context.env[name], file[name], name);
        }
        assert.equal(new Set(SECRETS.map((name) => file[name])).size, SECRETS.length);
      },
    });
    assert.equal(await runEnvironment(['novo', 'prazo'], options), 0);
    assert.deepEqual(
      contexts.map((context) => context.project),
      ['whatsapp-agent-verify-novo', 'whatsapp-agent-verify-prazo'],
    );
    assert.notEqual(seen[0].file.APP_DB_PASSWORD, seen[1].file.APP_DB_PASSWORD);
    for (const { folder } of seen) assert.ok(!existsSync(folder), 'diretório temporário removido');
  });

  it('variáveis COMPOSE_* do shell não chegam aos cenários', () => {
    const context = createContext('novo', {
      base: { PATH: '/bin', COMPOSE_FILE: 'outro.yaml', COMPOSE_PROJECT_NAME: 'whatsapp-agent' },
      port: 1234,
    });
    try {
      assert.equal(context.env.COMPOSE_FILE, undefined);
      assert.equal(context.env.COMPOSE_PROJECT_NAME, 'whatsapp-agent-verify-novo');
    } finally {
      context.dispose();
    }
  });

  it('toda chamada ao Docker fica no projeto de verificação', async () => {
    const { calls, options } = harness({
      run: async (context) => {
        await context.compose(['ps']);
      },
    });
    await runEnvironment(['novo'], options);
    for (const { line, env } of calls) {
      assert.equal(env.COMPOSE_PROJECT_NAME, 'whatsapp-agent-verify-novo', line);
      if (line.startsWith('docker compose ')) {
        assert.match(line, /^docker compose -p whatsapp-agent-verify-novo /, line);
      }
      assert.doesNotMatch(line, /prune/);
    }
  });

  for (const [name, run, code] of [
    ['sucesso', async () => {}, 0],
    [
      'falha',
      async () => {
        throw new Error('quebrou');
      },
      1,
    ],
  ]) {
    it(`remove contêineres, volumes e imagens do projeto, em ${name}`, async () => {
      const { calls, options } = harness({ run });
      assert.equal(await runEnvironment(['novo'], options), code);
      const down = calls.filter(({ line }) => line.includes(' down '));
      assert.ok(down.length >= 1);
      assert.match(down.at(-1).line, /down --volumes --remove-orphans --rmi local/);
    });
  }

  it('remove as imagens do projeto, e as que perderam o nome numa reconstrução', async () => {
    let built = 0;
    const { calls, options } = harness({
      run: async (context) => context.trackImages(),
      answers: (args) => {
        if (args[0] !== 'image' || args[1] !== 'inspect') return undefined;
        // `sha-1` perdeu o nome; as demais continuam nomeadas por alguém.
        if (args[3] === '{{.Id}}') return { stdout: `sha-${(built += 1)}\n` };
        return { stdout: args[4] === 'sha-1' ? '0\n' : '1\n' };
      },
    });
    assert.equal(await runEnvironment(['novo'], options), 0);
    const removed = calls
      .map(({ line }) => /^docker image rm (\S+)$/.exec(line)?.[1])
      .filter(Boolean);
    assert.deepEqual(removed, [
      ...['web', 'backend', 'evolution', 'appdb'].map((s) => `whatsapp-agent-verify-novo-${s}`),
      'sha-1',
    ]);
    assert.ok(calls.some(({ line }) => line.endsWith('reference=whatsapp-agent-verify-novo-*')));
  });

  it('imagem do projeto que sobra reprova o cenário', async () => {
    const { options } = harness({
      answers: (args) => (args[0] === 'images' ? { stdout: 'abc\n' } : undefined),
    });
    assert.equal(await runEnvironment(['novo'], options), 1);
  });

  it('uma falha em um cenário não impede os seguintes', async () => {
    const ran = [];
    const { options } = harness({
      run: async (_context, name) => {
        ran.push(name);
        if (name === 'novo') throw new Error('x');
      },
    });
    assert.equal(await runEnvironment(['novo', 'prazo'], options), 1);
    assert.deepEqual(ran, ['novo', 'prazo']);
  });

  it('nunca imprime valores de segredo, nem os trocados durante o cenário', async () => {
    const secrets = [];
    const { output, options } = harness({
      run: async (context) => {
        secrets.push(context.secrets.APP_DB_PASSWORD);
        context.setSecret('APP_DB_PASSWORD', 'SENTINELA-nova-senha');
        context.log(`valor ${secrets[0]} e ${context.secrets.APP_DB_PASSWORD}`);
        throw new Error(`falhou com ${context.secrets.WEBHOOK_SECRET}`);
      },
    });
    await runEnvironment(['novo'], options);
    const text = output.join('\n');
    assert.doesNotMatch(text, new RegExp(secrets[0]));
    assert.doesNotMatch(text, /SENTINELA-nova-senha/);
    assert.match(text, /falhou com \*\*\*/);
  });
});

describe('contas nos cenários', () => {
  /** Contexto com comandos falsos; `calls` guarda cada comando com a entrada padrão. */
  function fake({ port = 1234, answers = () => ({}) } = {}) {
    const calls = [];
    const exec = async (command, args, options = {}) => {
      const line = `${command} ${args.join(' ')}`;
      calls.push({ line, input: options.input, env: options.env });
      return { code: 0, stdout: '', stderr: '', ...answers(line) };
    };
    return { calls, context: createContext('novo', { base: { PATH: '/bin' }, port, exec }) };
  }

  it('a entrada padrão chega ao comando', async () => {
    const echo = 'process.stdin.pipe(process.stdout)';
    const result = await run(process.execPath, ['-e', echo], { capture: true, input: 'a\nb\n' });
    assert.deepEqual([result.code, result.stdout], [0, 'a\nb\n']);
  });

  it('um comando que não lê a entrada não derruba a verificação', async () => {
    const result = await run(process.execPath, ['-e', ''], { capture: true, input: 'x'.repeat(1e6) });
    assert.equal(result.code, 0);
  });

  it('nomes e senhas sintéticos: aceitos pelas regras, únicos e ocultados na saída', () => {
    const { context } = fake();
    try {
      const other = context.account('comum');
      assert.match(context.administrator.name, /^[a-z0-9-]{3,32}$/);
      assert.match(other.name, /^[a-z0-9-]{3,32}$/);
      assert.notEqual(other.name, context.administrator.name);
      assert.notEqual(other.password, context.administrator.password);
      assert.ok(other.password.length >= 12);
      for (const value of [other.name, other.password, context.administrator.password]) {
        assert.equal(context.redact(`x ${value}`), 'x ***');
      }
    } finally {
      context.dispose();
    }
  });

  it('o segredo de operador só existe quando um cenário antigo o pede', () => {
    const { context } = fake();
    try {
      assert.equal(context.env.OPERATOR_SECRET, undefined);
      const value = context.legacySecret('OPERATOR_SECRET');
      assert.equal(context.env.OPERATOR_SECRET, value);
      assert.equal(context.secrets.OPERATOR_SECRET, value);
      assert.equal(context.redact(value), '***');
      context.writeEnvFile(['OPERATOR_SECRET']);
      assert.equal(parseEnv(readFileSync(context.envFile, 'utf8')).OPERATOR_SECRET, value);
    } finally {
      context.dispose();
    }
  });

  it('cria e recupera o administrador pelo script, com uma linha por pedido', async () => {
    const { calls, context } = fake();
    try {
      const { name, password } = context.administrator;
      await createAdministrator(context);
      assert.match(calls[0].line, /infra\/scripts\/admin\.mjs create$/);
      assert.equal(calls[0].input, `${name}\n${password}\n${password}\n`);
      const next = context.account('novasenha').password;
      await recoverAdministrator(context, next);
      assert.match(calls[1].line, /infra\/scripts\/admin\.mjs recover$/);
      assert.equal(calls[1].input, `${next}\n${next}\n`);
      assert.equal(context.administrator.password, next);
      for (const { line } of calls) assert.ok(!line.includes(password) && !line.includes(next));
    } finally {
      context.dispose();
    }
  });

  it('comando recusado ou que ecoa a senha reprova, sem exibir valores', async () => {
    for (const answers of [() => ({ code: 1, stdout: 'recusado' }), undefined]) {
      let password;
      const { context } = fake({ answers: answers ?? (() => ({ stdout: password })) });
      try {
        password = context.administrator.password;
        await assert.rejects(createAdministrator(context), (error) => {
          assert.ok(!error.message.includes(password));
          return true;
        });
      } finally {
        context.dispose();
      }
    }
  });

  it('acesso de conta e acesso de operador das versões antigas', async () => {
    const received = [];
    const server = createServer((request, response) => {
      let body = '';
      request.on('data', (chunk) => (body += chunk));
      request.on('end', () => {
        received.push([request.method, request.url, JSON.parse(body)]);
        response.writeHead(request.url === '/api/session' ? 200 : 204, {
          'set-cookie': 'acesso=abc; Path=/api',
        });
        response.end();
      });
    }).listen(0, '127.0.0.1');
    await once(server, 'listening');
    const { context } = fake({ port: server.address().port });
    try {
      assert.equal(await login(context), 'acesso=abc');
      const secret = context.legacySecret('OPERATOR_SECRET');
      assert.equal(await operatorLogin(context), 'acesso=abc');
      const { name, password } = context.administrator;
      assert.deepEqual(received, [
        ['POST', '/api/session', { name, password }],
        ['POST', '/api/operator/session', { secret }],
      ]);
    } finally {
      context.dispose();
      server.close();
    }
  });

  it('nome ou senha sintéticos em um log reprovam', async () => {
    for (const pick of [(a) => a.name, (a) => a.password]) {
      let leaked = '';
      const { context } = fake({ answers: () => ({ stdout: `linha ${leaked}` }) });
      try {
        await expectCleanLogs(context);
        leaked = pick(context.account('outra'));
        await assert.rejects(expectCleanLogs(context), /não pode aparecer/);
      } finally {
        context.dispose();
      }
    }
  });
});

describe('infra/verify', () => {
  it('usa somente módulos do Node e arquivos do repositório', () => {
    const files = readdirSync(verify, { recursive: true }).filter((file) => file.endsWith('.mjs'));
    assert.ok(files.length >= 3);
    for (const file of files) {
      const source = readFileSync(`${verify}${file}`, 'utf8');
      for (const [, specifier] of source.matchAll(/^(?:import|export)[^;]*?\bfrom\s+'([^']+)'/gms)) {
        assert.match(specifier, /^(node:|\.{1,2}\/)/, `${file}: ${specifier}`);
      }
    }
  });

  it('o comando da raiz', () => {
    const { scripts } = JSON.parse(readFileSync(`${root}package.json`, 'utf8'));
    assert.equal(scripts['test:environment'], 'node infra/verify/environment.mjs');
  });
});
