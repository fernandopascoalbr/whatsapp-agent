import { describe, expect, it, vi } from 'vitest';
import { callProvider, classifyStatus, PROVIDER_TIMEOUT_MS } from '../src/integrations/ai-provider/http.js';
import { ProviderError } from '../src/integrations/ai-provider/index.js';

const TOKEN = 'SENTINELA-TOKEN-IA';
const BODY = 'SENTINELA-CORPO-PROVEDOR';
const init = { method: 'GET' as const, headers: { 'x-api-key': TOKEN } };

const reasonOf = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(ProviderError);
    const text = JSON.stringify(error, Object.getOwnPropertyNames(error)) + String(error);
    expect(text).not.toContain(TOKEN);
    expect(text).not.toContain(BODY);
    return (error as ProviderError).reason;
  }
  return 'ok';
};

describe('chamada HTTP ao provedor', () => {
  it('classifica os códigos', () => {
    expect([401, 403, 402, 429, 500, 503, 400, 404].map(classifyStatus)).toEqual([
      'auth', 'auth', 'quota', 'quota', 'unavailable', 'unavailable', 'invalid_response', 'invalid_response',
    ]);
  });

  it('usa prazo de 30 s, redirect error, sem repetição', async () => {
    const fetchMock = vi.fn(async () => new Response('{"a":1}', { status: 200 }));
    const timeout = vi.fn(() => new AbortController().signal);
    expect(await callProvider('http://x/y', init, { fetch: fetchMock as never, timeout })).toEqual({ a: 1 });
    expect(timeout).toHaveBeenCalledWith(PROVIDER_TIMEOUT_MS);
    expect(PROVIDER_TIMEOUT_MS).toBe(30_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const options = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(options.redirect).toBe('error');
  });

  it('prazo vencido vira timeout, rede vira unavailable, sem repetir', async () => {
    const controller = new AbortController();
    const hang = vi.fn((_url: string, o: RequestInit) => new Promise<Response>((_res, rej) => {
      o.signal!.addEventListener('abort', () => rej(new Error(TOKEN)));
    }));
    const pending = reasonOf(callProvider('http://x', init, { fetch: hang as never, timeout: () => controller.signal }));
    controller.abort();
    expect(await pending).toBe('timeout');
    expect(hang).toHaveBeenCalledTimes(1);

    const down = vi.fn(async () => { throw new TypeError(`${TOKEN} ECONNREFUSED`); });
    expect(await reasonOf(callProvider('http://x', init, { fetch: down as never }))).toBe('unavailable');
    expect(down).toHaveBeenCalledTimes(1);
  });

  it('erros HTTP e corpo ilegível não vazam corpo nem token', async () => {
    for (const [status, reason] of [[401, 'auth'], [429, 'quota'], [500, 'unavailable']] as const) {
      const f = async () => new Response(`${BODY} ${TOKEN}`, { status, headers: { 'x-leak': BODY } });
      expect(await reasonOf(callProvider('http://x', init, { fetch: f as never }))).toBe(reason);
    }
    const bad = async () => new Response(`não é json ${BODY}`, { status: 200 });
    expect(await reasonOf(callProvider('http://x', init, { fetch: bad as never }))).toBe('invalid_response');
  });

  it('não registra nada no console', async () => {
    const spies = (['log', 'error', 'warn'] as const).map((m) => vi.spyOn(console, m));
    const out = vi.spyOn(process.stdout, 'write');
    const err = vi.spyOn(process.stderr, 'write');
    await reasonOf(callProvider('http://x', init, { fetch: (async () => new Response(BODY, { status: 500 })) as never }));
    for (const s of [...spies, out, err]) expect(s).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });
});
