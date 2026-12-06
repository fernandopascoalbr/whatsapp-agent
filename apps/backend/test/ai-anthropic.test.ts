import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { anthropicAdapter } from '../src/integrations/ai-provider/anthropic.js';
import { ProviderError } from '../src/integrations/ai-provider/index.js';
import { LocalProviderServer } from './ai-local-server.js';

const server = new LocalProviderServer();
const TOKEN = 'SENTINELA-TOKEN-ANTHROPIC';
beforeAll(() => server.start());
afterAll(() => server.stop());
beforeEach(() => {
  server.status = 200;
  server.seen.length = 0;
});

const request = { token: TOKEN, model: 'modelo-x', system: 'sistema', turns: [{ role: 'user' as const, content: 'oi' }] };

describe('adaptador Anthropic', () => {
  it('valida por GET /v1/models?limit=1 com os cabeçalhos corretos', async () => {
    await anthropicAdapter(server.url).validate(TOKEN);
    const [seen] = server.seen;
    expect(seen).toMatchObject({ method: 'GET', url: '/v1/models?limit=1' });
    expect(seen!.headers['x-api-key']).toBe(TOKEN);
    expect(seen!.headers['anthropic-version']).toBe('2023-06-01');
    expect(seen!.body).toBe('');
  });

  it('redige por POST /v1/messages com corpo exato e devolve o primeiro bloco de texto', async () => {
    server.reply = { content: [{ type: 'thinking' }, { type: 'text', text: 'olá!' }, { type: 'text', text: 'outro' }] };
    expect(await anthropicAdapter(server.url).complete(request)).toBe('olá!');
    const [seen] = server.seen;
    expect(seen).toMatchObject({ method: 'POST', url: '/v1/messages' });
    expect(seen!.headers['x-api-key']).toBe(TOKEN);
    expect(seen!.headers['anthropic-version']).toBe('2023-06-01');
    expect(JSON.parse(seen!.body)).toEqual({
      model: 'modelo-x',
      max_tokens: 1024,
      system: 'sistema',
      messages: [{ role: 'user', content: 'oi' }],
    });
    expect(seen!.body).not.toContain(TOKEN);
  });

  it('resposta sem bloco de texto é invalid_response', async () => {
    for (const reply of [{ content: [] }, { content: [{ type: 'tool_use' }] }, {}, null, { content: [{ type: 'text', text: 3 }] }]) {
      server.reply = reply;
      await expect(anthropicAdapter(server.url).complete(request)).rejects.toMatchObject({ reason: 'invalid_response' });
    }
  });

  it('401 e 429 do provedor viram auth e quota', async () => {
    server.status = 401;
    await expect(anthropicAdapter(server.url).validate(TOKEN)).rejects.toBeInstanceOf(ProviderError);
    await expect(anthropicAdapter(server.url).validate(TOKEN)).rejects.toMatchObject({ reason: 'auth' });
    server.status = 429;
    await expect(anthropicAdapter(server.url).complete(request)).rejects.toMatchObject({ reason: 'quota' });
  });
});
