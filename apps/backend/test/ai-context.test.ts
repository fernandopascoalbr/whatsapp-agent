import { describe, expect, it } from 'vitest';
import {
  buildContext,
  type ContextMessage,
  DEFAULT_PROMPT,
  MAX_PROMPT_LENGTH,
} from '../src/integrations/ai-provider/index.js';
import { HISTORY_WINDOW_MS, MAX_HISTORY, MAX_TURN_LENGTH } from '../src/integrations/ai-provider/context.js';
import { FIXED_RULE } from '../src/integrations/ai-provider/default-prompt.js';

const T0 = new Date('2026-12-06T12:00:00Z');
const at = (minutesBefore: number) => new Date(T0.getTime() - minutesBefore * 60_000);
const msg = (minutesBefore: number, origin: string, text: string | null, extra: Partial<ContextMessage> = {}): ContextMessage => ({
  at: at(minutesBefore),
  origin,
  kind: 'text',
  text,
  caption: null,
  ...extra,
});
const trigger = msg(0, 'received', 'Olá, tudo bem?');

describe('contexto enviado ao provedor', () => {
  it('ordena, nomeia papéis e termina no gatilho', () => {
    const ctx = buildContext({
      trigger,
      prompt: null,
      history: [msg(5, 'agent', 'segunda'), msg(10, 'received', 'primeira'), trigger],
    });
    expect(ctx?.turns).toEqual([
      { role: 'user', content: 'primeira' },
      { role: 'assistant', content: 'segunda' },
      { role: 'user', content: 'Olá, tudo bem?' },
    ]);
  });

  it('limita a 20 mensagens e às 24 h anteriores ao gatilho', () => {
    const many = Array.from({ length: 30 }, (_, i) => msg(i + 1, i % 2 ? 'received' : 'platform', `m${i + 1}`));
    const ctx = buildContext({ trigger, prompt: null, history: many });
    const text = ctx!.turns.map((t) => t.content).join('\n');
    expect(text).toContain('m1');
    expect(text).toContain('m20');
    expect(text).not.toContain('m21');
    const old = msg(HISTORY_WINDOW_MS / 60_000 + 1, 'received', 'antiga');
    const edge = msg(HISTORY_WINDOW_MS / 60_000, 'received', 'limite');
    const later: ContextMessage = { ...msg(0, 'received', 'posterior'), at: new Date(T0.getTime() + 1000) };
    const joined = buildContext({ trigger, prompt: null, history: [old, edge, later] })!.turns[0]!.content;
    expect(joined).toContain('limite');
    expect(joined).not.toContain('antiga');
    expect(joined).not.toContain('posterior');
    expect(MAX_HISTORY).toBe(20);
  });

  it('omite mídia sem legenda e usa a legenda só no gatilho', () => {
    const image = msg(3, 'received', null, { kind: 'image', caption: 'LEGENDA-ANTIGA' });
    const imageTrigger = msg(0, 'received', null, { kind: 'image', caption: 'legenda do gatilho' });
    const ctx = buildContext({ trigger: imageTrigger, prompt: null, history: [image, msg(4, 'received', 'texto')] });
    expect(JSON.stringify(ctx)).not.toContain('LEGENDA-ANTIGA');
    expect(ctx!.turns.at(-1)).toEqual({ role: 'user', content: 'texto\n\nlegenda do gatilho' });
    expect(buildContext({ trigger: msg(0, 'received', null, { kind: 'image' }), prompt: null, history: [] })).toBeNull();
  });

  it('une turnos do mesmo papel e remove assistente inicial', () => {
    const ctx = buildContext({
      trigger,
      prompt: null,
      history: [msg(9, 'agent', 'eu antes'), msg(8, 'received', 'a'), msg(7, 'received', 'b'), msg(6, 'agent', 'c'), msg(5, 'agent', 'd')],
    });
    expect(ctx!.turns).toEqual([
      { role: 'user', content: 'a\n\nb' },
      { role: 'assistant', content: 'c\n\nd' },
      { role: 'user', content: 'Olá, tudo bem?' },
    ]);
  });

  it('trunca texto gigante', () => {
    const ctx = buildContext({ trigger: msg(0, 'received', 'x'.repeat(65_536)), prompt: null, history: [] });
    expect(ctx!.turns[0]!.content).toHaveLength(MAX_TURN_LENGTH);
  });

  it('prompt da dona ou padrão em inglês, sempre com a regra fixa', () => {
    const own = buildContext({ trigger, prompt: 'Seja formal.', history: [] })!.system;
    expect(own.startsWith('Seja formal.')).toBe(true);
    expect(own).toContain(FIXED_RULE);
    expect(own).not.toContain(DEFAULT_PROMPT);
    const def = buildContext({ trigger, prompt: '  ', history: [] })!.system;
    expect(def.startsWith(DEFAULT_PROMPT)).toBe(true);
    expect(def).toContain(FIXED_RULE);
    expect(DEFAULT_PROMPT).toMatch(/same language/);
    expect(MAX_PROMPT_LENGTH).toBe(4000);
  });
});
