/** Tipos da caixa de entrada (data-model da 005). As operações do armazenamento vêm em outra fase. */

export type MessageKind =
  | 'text'
  | 'image'
  | 'audio'
  | 'video'
  | 'document'
  | 'sticker'
  | 'location'
  | 'contact'
  | 'unsupported';

export type ImageRefusal = 'too_large' | 'not_delivered' | 'not_image' | 'dimensions';

/** Mensagem recebida da integração, já reduzida ao que se guarda. */
export interface InboundMessage {
  externalId: string;
  fromMe: boolean;
  rawAt: Date;
  kind: MessageKind;
  text: string | null;
  textTruncated: boolean;
  mediaBytes: number | null;
  chat:
    | { kind: 'direct'; number: string; name: string | null }
    | { kind: 'group'; jid: string; authorNumber: string | null; authorName: string | null };
  image?:
    | { mime: string; width: number; height: number; data: Buffer }
    | { reason: ImageRefusal };
}
