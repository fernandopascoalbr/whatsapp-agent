import { describe, expect, it } from 'vitest';
import { buildContext, type ContextMessage } from '../src/integrations/ai-provider/index.js';
import { FakeAiProvider } from './fake-ai-provider.js';

const NAME = 'SENTINELA-NOME-CONTATO';
const NUMBER = '5511999990000';
const IMAGE = 'SENTINELA-IMAGEM-BASE64';
const GROUP = 'SENTINELA-GRUPO';
const T0 = new Date('2026-12-06T12:00:00Z');
const at = (m: number) => new Date(T0.getTime() - m * 60_000);

describe('minimização do que vai ao provedor', () => {
  it('nome, número, mídia e grupo nunca chegam ao provedor simulado', async () => {
    // Campos pessoais existem na mensagem da coleta; o contexto só lê origem, tipo e texto.
    const withPersonal = (m: ContextMessage): ContextMessage =>
      ({ ...m, name: NAME, number: NUMBER, media: IMAGE, group: GROUP }) as ContextMessage;
    const history = [
      withPersonal({ at: at(30), origin: 'received', kind: 'text', text: 'bom dia', caption: null }),
      withPersonal({ at: at(20), origin: 'received', kind: 'image', text: null, caption: `${IMAGE} legenda antiga` }),
      withPersonal({ at: at(10), origin: 'agent', kind: 'text', text: 'bom dia, tudo bem', caption: null }),
    ];
    const trigger = withPersonal({ at: at(0), origin: 'received', kind: 'text', text: 'preciso de ajuda', caption: null });
    const ctx = buildContext({ trigger, history, prompt: 'Seja gentil.' })!;

    const provider = new FakeAiProvider();
    await provider.complete('anthropic', { token: 'SENTINELA-TOKEN', model: 'm', ...ctx });
    expect(provider.calls).toBe(1);
    for (const sentinel of [NAME, NUMBER, IMAGE, GROUP]) expect(provider.everything).not.toContain(sentinel);
    expect(provider.everything).toContain('preciso de ajuda');
  });

  it('o provedor simulado programa resposta, erro, atraso e captura', async () => {
    const provider = new FakeAiProvider();
    let release!: () => void;
    provider.gate = new Promise((r) => (release = r));
    const pending = provider.complete('openai', { token: 't', model: 'm', system: 's', turns: [] });
    release();
    expect(await pending).toBe(provider.reply);
    provider.failure = 'quota';
    await expect(provider.complete('openai', { token: 't', model: 'm', system: 's', turns: [] })).rejects.toMatchObject({ reason: 'quota' });
    expect(provider.calls).toBe(2);
  });
});
