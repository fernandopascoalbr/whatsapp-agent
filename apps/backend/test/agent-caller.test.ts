// Chamador real do provedor (pendência da T020; FR-008, FR-009): contexto mínimo, token aberto só aqui e
// falhas do provedor traduzidas em `CallOutcome`. Provedor simulado em servidor HTTP local. Dados sintéticos.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { AiCaller } from '../src/features/agent/ai-caller.service.js';
import { createAiProvider, ProviderError } from '../src/integrations/ai-provider/index.js';
import { createTokenCipher } from '../src/shared/token-cipher.js';
import type { CallStart, Storage } from '../src/storage/index.js';
import { KEY, OTHER_KEY } from './agent-app.js';
import { LocalProviderServer } from './ai-local-server.js';

const ACCOUNT = 'conta-sintetica';
const TOKEN = 'SENTINELA-token-anthropic-0001';
const at = (minutes: number) => new Date(Date.UTC(2026, 0, 1, 12, minutes));

const start = (changes: Partial<CallStart> = {}): CallStart => ({
  outcome: 'call', ruleVersion: 1, accountId: ACCOUNT, connectionId: 'c', conversationId: 'v',
  triggerMessageId: 'm', provider: 'anthropic', model: null, prompt: null, mode: 'approval', ...changes,
});

describe('chamador do provedor', () => {
  const server = new LocalProviderServer();
  const cipher = createTokenCipher(KEY);
  let secret: Buffer | undefined;
  let found: Awaited<ReturnType<Storage['inbox']['contextMessages']>>;
  let unreadable: string[];
  let storage: Storage;
  const caller = (key = KEY, complete?: () => Promise<string>) => {
    const ai = createAiProvider({ anthropicBaseUrl: server.url, openaiBaseUrl: server.url });
    return new AiCaller(storage, complete ? { ...ai, complete } : ai, createTokenCipher(key));
  };

  beforeEach(async () => {
    if (!server.url) await server.start();
    server.seen.length = 0;
    server.status = 200;
    server.reply = { content: [{ type: 'text', text: 'SENTINELA-resposta-do-provedor' }] };
    secret = cipher.seal(TOKEN, ACCOUNT, 'anthropic');
    found = {
      trigger: { at: at(10), origin: 'received', kind: 'text', text: 'SENTINELA-pergunta' },
      history: [
        { at: at(1), origin: 'received', kind: 'text', text: 'SENTINELA-antes' },
        { at: at(2), origin: 'platform', kind: 'text', text: 'SENTINELA-resposta-da-dona' },
        { at: at(3), origin: 'received', kind: 'image', text: 'SENTINELA-legenda' },
      ],
    };
    unreadable = [];
    storage = {
      agent: {
        credentials: {
          find: async () => secret,
          markUnreadable: async (_a: string, provider: string) => void unreadable.push(provider),
        },
      },
      inbox: { contextMessages: async () => found },
    } as unknown as Storage;
  });
  afterAll(() => server.stop());

  it('abre o token, monta só o texto e devolve a resposta do provedor', async () => {
    const outcome = await caller().call(start({ prompt: 'SENTINELA-prompt' }));
    expect(outcome).toEqual({ ok: true, text: 'SENTINELA-resposta-do-provedor' });
    expect(server.seen).toHaveLength(1);
    const sent = JSON.stringify(server.seen[0]);
    expect(sent).toContain('SENTINELA-pergunta');
    expect(sent).toContain('SENTINELA-antes');
    expect(sent).toContain('SENTINELA-resposta-da-dona');
    expect(sent).not.toContain('SENTINELA-legenda');
    expect(unreadable).toEqual([]);
  });

  it('falha do provedor vira o motivo da execução, sem texto da exceção', async () => {
    for (const [status, reason] of [[401, 'auth'], [429, 'quota'], [503, 'unavailable']] as const) {
      server.status = status;
      expect(await caller().call(start())).toEqual({ ok: false, reason });
    }
    const direct = caller(KEY, () => Promise.reject(new ProviderError('timeout')));
    expect(await direct.call(start())).toEqual({ ok: false, reason: 'timeout' });
  });

  it('gatilho sem texto ou mensagem apagada: invalid_response, nenhuma chamada', async () => {
    found = { trigger: { at: at(10), origin: 'received', kind: 'image', text: null }, history: [] };
    expect(await caller().call(start())).toEqual({ ok: false, reason: 'invalid_response' });
    found = undefined;
    expect(await caller().call(start())).toEqual({ ok: false, reason: 'invalid_response' });
    expect(server.seen).toHaveLength(0);
  });

  it('token que a chave atual não abre: pausa por token_unreadable e não chama', async () => {
    expect(await caller(OTHER_KEY).call(start())).toEqual({ ok: false, reason: 'unavailable' });
    expect(unreadable).toEqual(['anthropic']);
    expect(server.seen).toHaveLength(0);
  });

  it('token removido no intervalo: não pausa e não chama', async () => {
    secret = undefined;
    expect(await caller().call(start())).toEqual({ ok: false, reason: 'unavailable' });
    expect(unreadable).toEqual([]);
    expect(server.seen).toHaveLength(0);
  });
});
