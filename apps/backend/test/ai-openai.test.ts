import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { openaiAdapter } from '../src/integrations/ai-provider/openai.js';
import { LocalProviderServer } from './ai-local-server.js';

const server = new LocalProviderServer();
const TOKEN = 'SENTINELA-TOKEN-OPENAI';
beforeAll(() => server.start());
afterAll(() => server.stop());
beforeEach(() => {
  server.status = 200;
  server.seen.length = 0;
});

const request = {
  token: TOKEN,
  model: 'modelo-y',
  system: 'sistema',
  turns: [{ role: 'user' as const, content: 'oi' }, { role: 'assistant' as const, content: 'ola' }, { role: 'user' as const, content: 'e aí' }],
};

describe('adaptador OpenAI', () => {
  it('valida por GET /v1/models com Authorization Bearer', async () => {
    await openaiAdapter(server.url).validate(TOKEN);
    const [seen] = server.seen;
    expect(seen).toMatchObject({ method: 'GET', url: '/v1/models' });
    expect(seen!.headers.authorization).toBe(`Bearer ${TOKEN}`);
  });

  it('redige por POST /v1/chat/completions com corpo exato', async () => {
    server.reply = { choices: [{ message: { content: 'olá!' } }] };
    expect(await openaiAdapter(server.url).complete(request)).toBe('olá!');
    const [seen] = server.seen;
    expect(seen).toMatchObject({ method: 'POST', url: '/v1/chat/completions' });
    expect(seen!.headers.authorization).toBe(`Bearer ${TOKEN}`);
    expect(JSON.parse(seen!.body)).toEqual({
      model: 'modelo-y',
      max_completion_tokens: 1024,
      messages: [
        { role: 'system', content: 'sistema' },
        { role: 'user', content: 'oi' },
        { role: 'assistant', content: 'ola' },
        { role: 'user', content: 'e aí' },
      ],
    });
    expect(seen!.body).not.toContain(TOKEN);
  });

  it('conteúdo ausente ou vazio é invalid_response', async () => {
    for (const reply of [{ choices: [] }, { choices: [{ message: {} }] }, { choices: [{ message: { content: '  ' } }] }, { choices: [{ message: { content: null } }] }, {}, null]) {
      server.reply = reply;
      await expect(openaiAdapter(server.url).complete(request)).rejects.toMatchObject({ reason: 'invalid_response' });
    }
  });

  it('402 vira quota e 403 vira auth', async () => {
    server.status = 402;
    await expect(openaiAdapter(server.url).complete(request)).rejects.toMatchObject({ reason: 'quota' });
    server.status = 403;
    await expect(openaiAdapter(server.url).validate(TOKEN)).rejects.toMatchObject({ reason: 'auth' });
  });
});
