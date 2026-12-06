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
  /** A mensagem já estava guardada: não conta, mas o vínculo existe e o aviso é confirmado. */
  repeated?: true;
  /** A mensagem foi guardada. */
  stored: boolean;
  /** JID do grupo cujo nome falta ou passou de 1 hora; o serviço o obtém depois da transação. */
  needsGroupName?: string;
}

/** O que a tela e a coleta leem da conexão da conta (data-model, `connection`). */
export interface InboxSettings {
  acceptedVersion: number | null;
  collectFrom: Date | null;
  retentionDays: number;
  sealedAt: Date | null;
  /** Estado do vínculo vigente; `null` sem vínculo. */
  linkState: 'creating' | 'linked' | 'ending' | null;
}

/** Operações da caixa de entrada. Todas têm o prazo do armazenamento e falham com `StorageUnavailableError`. */
export interface InboxStore {
  /** Configuração da conexão da conta; sem conexão, `undefined`. */
  settings(accountId: string): Promise<InboxSettings | undefined>;
  /**
   * Grava o aceite da versão vigente e começa a coleta no instante `now` (só do que chegar depois),
   * se o acesso ainda vale. Aceite já dado na versão vigente não muda nada. `false`: acesso encerrado.
   */
  accept(accountId: string, access: Buffer, now: Date): Promise<boolean>;
  /** Nome obtido do grupo da conexão com esse vínculo; sem a conversa, nada muda. */
  setGroupName(linkName: string, groupJid: string, name: string, now: Date): Promise<void>;
}

/** Ponto de pausa somente para testes de concorrência (research R9). */
export interface Hooks {
  at(point: 'collect:locked' | 'deactivate:locked' | (string & {})): Promise<void> | void;
}
