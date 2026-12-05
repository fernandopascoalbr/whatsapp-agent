import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../evolution/healthcheck.mjs', import.meta.url));
const KEY = 'chave-ficticia-de-teste';

// O healthcheck usa sempre a porta 8080 do próprio contêiner; no teste, um módulo carregado antes
// dele redireciona o `fetch` para o servidor falso e registra o endereço pedido.
const redirect = (port) =>
  'data:text/javascript,' +
  encodeURIComponent(`
    const original = globalThis.fetch;
    globalThis.fetch = (url, options) => {
      if (String(url) !== 'http://127.0.0.1:8080/instance/fetchInstances') process.exit(99);
      return original('http://127.0.0.1:${port}/instance/fetchInstances', options);
    };
  `);

async function run(port, key = KEY) {
  const child = spawn(process.execPath, ['--import', redirect(port), script], {
    env: { AUTHENTICATION_API_KEY: key },
  });
  let output = '';
  child.stdout.on('data', (chunk) => (output += chunk));
  child.stderr.on('data', (chunk) => (output += chunk));
  const [code] = await once(child, 'close');
  return { code, output };
}

async function withServer(handler, body) {
  const server = createServer(handler);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    return await body(server.address().port);
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

const answer = (status) => (request, response) => {
  const authorized = request.headers.apikey === KEY;
  response.writeHead(authorized ? status : 401).end('SENTINELA-CORPO');
};

describe('healthcheck da evolution', () => {
  for (const [status, expected] of [
    [200, 0],
    [401, 1],
    [500, 1],
  ]) {
    it(`resposta ${status} → saída ${expected}, sem imprimir nada`, async () => {
      const result = await withServer(answer(status), (port) => run(port));
      assert.deepEqual(result, { code: expected, output: '' });
    });
  }

  it('chave diferente da esperada → saída 1', async () => {
    const result = await withServer(answer(200), (port) => run(port, 'outra-ficticia'));
    assert.deepEqual(result, { code: 1, output: '' });
  });

  it('conexão recusada → saída 1', async () => {
    const port = await withServer(answer(200), async (open) => open);
    assert.deepEqual(await run(port), { code: 1, output: '' });
  });

  it('sem resposta em 4 s → saída 1', async () => {
    const started = Date.now();
    const result = await withServer(
      () => {},
      (port) => run(port),
    );
    assert.deepEqual(result, { code: 1, output: '' });
    const elapsed = Date.now() - started;
    assert.ok(elapsed >= 3900 && elapsed < 6000, `levou ${elapsed} ms`);
  });
});
