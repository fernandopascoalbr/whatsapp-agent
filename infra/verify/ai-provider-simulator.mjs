// Provedor de IA simulado (Anthropic e OpenAI) para test:environment; nunca faz parte do ambiente. Só
// Node. Não registra nada em log: o que entrou fica só na memória e sai apenas como contagens.
// Controle: POST /__mode {mode}  (ok|auth|quota|timeout|invalid|unavailable), POST /__needles {values},
// GET /__stats, POST /__reset. Tokens que começam com "rejected" são recusados na validação.
import { createServer } from 'node:http';

let mode = 'ok';
let needles = [];
const stats = { validate: 0, complete: 0, anthropic: 0, openai: 0, matches: {} };

const reply = (response, status, body) => {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(body === undefined ? '' : JSON.stringify(body));
};

const read = (request) =>
  new Promise((resolve) => {
    const chunks = [];
    request.on('data', (chunk) => chunks.push(chunk));
    request.on('end', () => resolve(Buffer.concat(chunks).toString()));
  });

const tokenOf = (request) =>
  request.headers['x-api-key'] ?? String(request.headers.authorization ?? '').replace(/^Bearer /, '');

const failure = (response) => {
  if (mode === 'auth') return reply(response, 401, { error: 'auth' }), true;
  if (mode === 'quota') return reply(response, 429, { error: 'quota' }), true;
  if (mode === 'unavailable') return reply(response, 503, { error: 'down' }), true;
  // timeout: a resposta nunca vem; o chamador desiste no prazo dele.
  if (mode === 'timeout') return true;
  return false;
};

createServer(async (request, response) => {
  const path = new URL(request.url, 'http://x').pathname;
  const text = await read(request);
  if (path === '/__mode') return mode = JSON.parse(text).mode, reply(response, 204);
  if (path === '/__needles') return needles = JSON.parse(text).values, reply(response, 204);
  if (path === '/__reset') {
    Object.assign(stats, { validate: 0, complete: 0, anthropic: 0, openai: 0, matches: {} });
    mode = 'ok';
    return reply(response, 204);
  }
  if (path === '/__stats') return reply(response, 200, { ...stats, mode });

  if (request.method === 'GET' && path === '/v1/models') {
    stats.validate += 1;
    if (String(tokenOf(request)).startsWith('rejected')) return reply(response, 401, { error: 'auth' });
    if (mode === 'unavailable') return reply(response, 503, { error: 'down' });
    return reply(response, 200, { data: [] });
  }
  const anthropic = request.method === 'POST' && path === '/v1/messages';
  const openai = request.method === 'POST' && path === '/v1/chat/completions';
  if (anthropic || openai) {
    stats.complete += 1;
    stats[anthropic ? 'anthropic' : 'openai'] += 1;
    for (const needle of needles) if (text.includes(needle)) stats.matches[needle] = (stats.matches[needle] ?? 0) + 1;
    if (failure(response)) return;
    if (mode === 'invalid') return reply(response, 200, { sem: 'texto' });
    const answer = `RESPOSTA-SIMULADA-${stats.complete}`;
    return reply(
      response,
      200,
      anthropic
        ? { content: [{ type: 'text', text: answer }] }
        : { choices: [{ message: { role: 'assistant', content: answer } }] },
    );
  }
  return reply(response, 404);
}).listen(8080, '0.0.0.0');
