// Monta o que sai ao provedor (FR-008, R6): só texto, sem nomes, números, mídia, grupos ou outras conversas.
// Função pura: quem chama entrega as mensagens da conversa já lidas do armazenamento.
import { systemPrompt } from './default-prompt.js';

export const MAX_HISTORY = 20;
export const HISTORY_WINDOW_MS = 24 * 60 * 60_000;
/** Limite por mensagem no contexto (um texto de 65.536 caracteres é cortado aqui). */
export const MAX_TURN_LENGTH = 4000;

export interface ContextMessage {
  at: Date;
  /** `received` é o contato; qualquer outra origem é a dona ("eu"). */
  origin: string;
  kind: string;
  text: string | null;
  caption: string | null;
}

export interface Turn {
  role: 'user' | 'assistant';
  content: string;
}

export interface ProviderContext {
  system: string;
  turns: Turn[];
}

function clip(text: string): string {
  if (text.length <= MAX_TURN_LENGTH) return text;
  const cut = text.slice(0, MAX_TURN_LENGTH);
  const last = cut.charCodeAt(cut.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? cut.slice(0, -1) : cut;
}

/** `history` pode vir em qualquer ordem e conter o próprio gatilho; só valem as 24 h anteriores a ele. */
export function buildContext(input: {
  trigger: ContextMessage;
  history: ContextMessage[];
  prompt: string | null;
}): ProviderContext | null {
  const { trigger } = input;
  const triggerText = (trigger.kind === 'text' ? trigger.text : trigger.caption)?.trim();
  if (!triggerText) return null;

  const from = trigger.at.getTime() - HISTORY_WINDOW_MS;
  const past = input.history
    .filter((m) => m !== trigger && m.kind === 'text' && m.text && m.text.trim() !== '')
    .filter((m) => m.at.getTime() < trigger.at.getTime() && m.at.getTime() >= from)
    .sort((a, b) => a.at.getTime() - b.at.getTime())
    .slice(-MAX_HISTORY);

  const raw: Turn[] = [
    ...past.map((m): Turn => ({ role: m.origin === 'received' ? 'user' : 'assistant', content: clip((m.text ?? '').trim()) })),
    { role: 'user', content: clip(triggerText) },
  ];

  const turns: Turn[] = [];
  for (const turn of raw) {
    const previous = turns[turns.length - 1];
    if (previous && previous.role === turn.role) previous.content += `\n\n${turn.content}`;
    else turns.push({ ...turn });
  }
  if (turns[0]?.role === 'assistant') turns.shift();
  return { system: systemPrompt(input.prompt), turns };
}
