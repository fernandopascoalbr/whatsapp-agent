/**
 * Leitura de um aviso `messages.upsert` (contracts/evolution.md): só os campos do contrato são
 * lidos; miniaturas, chaves, endereços e contexto são descartados sem serem guardados. Nunca lança
 * nem repete conteúdo: o resultado é uma mensagem, um aviso ignorado (conta, não guarda) ou inválido.
 */
import type { ImageRefusal, InboundMessage, MessageKind } from '../../storage/index.js';
import { readImageHeader } from './image-header.js';

export const MAX_TEXT = 65_536;
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const MAX_NAME = 256;
const MAX_EXTERNAL_ID = 128;
const NUMBER = /^[0-9]{5,20}$/;

export type MessageParse =
  | { outcome: 'message'; message: InboundMessage }
  | { outcome: 'ignored' }
  | { outcome: 'invalid' };

const INVALID: MessageParse = { outcome: 'invalid' };
const IGNORED: MessageParse = { outcome: 'ignored' };

type Dict = Record<string, unknown>;
const dict = (value: unknown): Dict | undefined =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Dict) : undefined;
const str = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);

/** Corta em `max` unidades sem deixar meio par substituto. */
function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const last = cut.charCodeAt(cut.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? cut.slice(0, -1) : cut;
}

function name(value: unknown): string | null {
  const text = str(value)?.trim();
  return text ? clip(text, MAX_NAME) : null;
}

/** Número da parte de usuário de um JID `@s.whatsapp.net`, sem sufixo de dispositivo. */
function userNumber(jid: unknown): string | undefined {
  const text = str(jid);
  const suffix = '@s.whatsapp.net';
  if (!text?.endsWith(suffix)) return undefined;
  const number = text.slice(0, -suffix.length).split(':')[0] as string;
  return NUMBER.test(number) ? number : undefined;
}

function size(value: unknown): number | null {
  const parsed = typeof value === 'string' && /^[0-9]{1,15}$/.test(value) ? Number(value) : value;
  return typeof parsed === 'number' && Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

const MEDIA: Record<string, MessageKind> = {
  imageMessage: 'image',
  audioMessage: 'audio',
  videoMessage: 'video',
  documentMessage: 'document',
  stickerMessage: 'sticker',
  locationMessage: 'location',
  liveLocationMessage: 'location',
  contactMessage: 'contact',
  contactsArrayMessage: 'contact',
};

function isEdit(protocol: Dict | undefined): boolean {
  return protocol !== undefined && (protocol.type === 14 || protocol.editedMessage !== undefined);
}

/** `undefined` = mensagem de protocolo sem conteúdo de conversa (ignorada). */
function classify(message: Dict, messageType: unknown): { kind: MessageKind; body?: Dict } | undefined {
  if (typeof message.conversation === 'string') return { kind: 'text' };
  const extended = dict(message.extendedTextMessage);
  if (extended && typeof extended.text === 'string') return { kind: 'text', body: extended };
  for (const [key, kind] of Object.entries(MEDIA)) {
    const body = dict(message[key]);
    if (body) return { kind, body };
  }
  const protocol = dict(message.protocolMessage);
  if (protocol || messageType === 'protocolMessage') return isEdit(protocol) ? { kind: 'unsupported' } : undefined;
  return { kind: 'unsupported' };
}

const refusal = (reason: ImageRefusal) => ({ reason }) as const;

/** Imagem: confere o tamanho sobre o base64 antes de decodificar e lê só o cabeçalho. */
function readImage(
  body: Dict,
  base64: unknown,
): { kind: MessageKind; image: InboundMessage['image']; bytes?: number } {
  const declared = size(body.fileLength);
  if (declared !== null && declared > MAX_IMAGE_BYTES) return { kind: 'image', image: refusal('too_large') };
  if (typeof base64 !== 'string' || base64.length === 0) {
    return { kind: 'image', image: refusal('not_delivered') };
  }
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  if ((base64.length * 3) / 4 - padding > MAX_IMAGE_BYTES) return { kind: 'image', image: refusal('too_large') };
  const mime = str(body.mimetype)?.split(';')[0]?.trim().toLowerCase() ?? '';
  const data = Buffer.from(base64, 'base64');
  const header = readImageHeader(data, mime);
  if (!header.ok) return { kind: 'image', image: refusal(header.reason) };
  if (header.animated) return { kind: 'sticker', image: undefined };
  return {
    kind: 'image',
    image: { mime: header.mime, width: header.width, height: header.height, data },
    bytes: data.length,
  };
}

export function parseMessageNotice(data: unknown): MessageParse {
  const root = dict(data);
  const key = dict(root?.key);
  const content = dict(root?.message);
  if (!root || !key || !content) return INVALID;
  const externalId = str(key.id);
  const remoteJid = str(key.remoteJid);
  const timestamp = root.messageTimestamp;
  if (
    !externalId ||
    externalId.length > MAX_EXTERNAL_ID ||
    !remoteJid ||
    typeof key.fromMe !== 'boolean' ||
    typeof timestamp !== 'number' ||
    !Number.isFinite(timestamp) ||
    timestamp < 0
  ) {
    return INVALID;
  }
  const rawAt = new Date(timestamp * 1000);
  if (Number.isNaN(rawAt.getTime())) return INVALID;
  const fromMe = key.fromMe;

  const jid = remoteJid.endsWith('@lid') && userNumber(key.remoteJidAlt) ? (key.remoteJidAlt as string) : remoteJid;
  const pushName = fromMe ? null : name(root.pushName);
  let chat: InboundMessage['chat'];
  const number = userNumber(jid);
  if (number) {
    chat = { kind: 'direct', number, name: pushName };
  } else if (jid.endsWith('@g.us') && jid.length <= 64 && jid.length > '@g.us'.length) {
    chat = {
      kind: 'group',
      jid,
      authorNumber: fromMe ? null : (userNumber(key.participant) ?? null),
      authorName: pushName,
    };
  } else {
    return IGNORED;
  }

  const found = classify(content, root.messageType);
  if (!found) return IGNORED;

  let { kind } = found;
  let image: InboundMessage['image'];
  let mediaBytes = found.body && kind !== 'text' ? size(found.body.fileLength) : null;
  if (kind === 'image' && found.body) {
    const read = readImage(found.body, content.base64);
    kind = read.kind;
    image = read.image;
    if (read.bytes !== undefined) mediaBytes = read.bytes;
  }

  let text: string | null = null;
  if (kind === 'text') {
    text = typeof content.conversation === 'string' ? content.conversation : (str(found.body?.text) ?? null);
  } else if (kind !== 'unsupported') {
    text = str(found.body?.caption) ?? null;
  }
  const textTruncated = text !== null && text.length > MAX_TEXT;
  if (text !== null) text = clip(text, MAX_TEXT);

  const message: InboundMessage = { externalId, fromMe, rawAt, kind, text, textTruncated, mediaBytes, chat };
  if (image) message.image = image;
  return { outcome: 'message', message };
}
