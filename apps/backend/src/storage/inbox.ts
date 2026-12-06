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

/** Versão do texto de aceite vigente; subi-la pausa a coleta de todas as conexões até novo aceite. */
export const CURRENT_ACCEPT_VERSION = 1;

/** Teto de imagens guardadas por conexão (inclusive as seladas): 200 MB. */
export const IMAGE_QUOTA_BYTES = 200 * 1024 * 1024;

/** Resultado de `recordNotice`. */
export interface RecordResult {
  /** O aviso foi somado (vínculo vigente e não repetido). */
  counted: boolean;
  /** A mensagem foi guardada. */
  stored: boolean;
  /** JID do grupo cujo nome falta ou passou de 1 hora; o serviço o obtém depois da transação. */
  needsGroupName?: string;
}

/** Ponto de pausa somente para testes de concorrência (research R9). */
export interface Hooks {
  at(point: 'collect:locked' | 'deactivate:locked' | (string & {})): Promise<void> | void;
}
