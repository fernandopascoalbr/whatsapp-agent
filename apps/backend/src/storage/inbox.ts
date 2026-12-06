/** Tipos da caixa de entrada (data-model da 005). As operações do armazenamento vêm em outra fase. */
import type { ContextRow } from './inbox-agent-sql.js';

export type { ContextRow };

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

/** Posição de uma página: a última linha vista (horário e identificador). */
export interface Cursor {
  at: Date;
  id: string;
}

/** `limit` já limitado pelo serviço; `before` lista só o que vem depois da posição. */
export interface Page {
  limit: number;
  before?: Cursor;
}

export interface Paged<T> {
  items: T[];
  /** Posição da última linha, se há mais. */
  next: Cursor | null;
}

export interface ConversationItem {
  id: string;
  kind: 'direct' | 'group';
  name: string | null;
  number: string | null;
  /** Contato e marca manual (006); só nas conversas individuais. */
  contactId?: string;
  manual?: boolean;
  lastAt: Date;
  last: { kind: MessageKind; text: string | null; origin: string } | null;
}

export interface MessageItem {
  id: string;
  origin: string;
  kind: MessageKind;
  text: string | null;
  truncated: boolean;
  at: Date;
  authorName: string | null;
  authorNumber: string | null;
  bytes: number | null;
  image: { state: 'stored' | 'not_stored'; reason?: string; width?: number; height?: number } | null;
  send: { state: string; error?: string } | null;
}

export interface ContactItem {
  id: string;
  conversationId: string;
  name: string | null;
  number: string;
  manual: boolean;
}

export interface MediaItem {
  messageId: string;
  conversationId: string;
  kind: MessageKind;
  bytes: number | null;
  caption: string | null;
  at: Date;
  imageState: 'stored' | 'not_stored' | null;
}

/** Causa estável de uma falha de envio (nunca o que a integração respondeu). */
export type SendError = 'INTEGRATION_UNAVAILABLE' | 'REJECTED';

/** Início de um envio manual (research R8). */
export interface BeginSend {
  accountId: string;
  conversationId: string;
  /** Vínculo vigente em que o envio será feito; outro vínculo na hora de gravar recusa. */
  linkName: string;
  /** Chave da tela (UUID): decide quem aciona a integração. */
  key: string;
  text: string;
  now: Date;
  /** Origem da linha: `agent` para a resposta automática; a aprovação editada e o envio manual são `platform`. */
  origin?: 'agent' | 'platform';
  /**
   * Chamada só quando uma linha nova seria criada (repetição de chave, conversa ausente e grupo não
   * chegam aqui); `false` recusa por limite.
   */
  allow: () => boolean;
}

export type SendStart =
  /** Linha `sending` nova, ou `failed` reaberta: quem recebe isto aciona a integração, para `number`. */
  | { outcome: 'started'; id: string; number: string; item: MessageItem }
  /** Mesma chave e mesmo texto: a linha existente, sem acionar a integração. */
  | { outcome: 'existing'; item: MessageItem }
  | { outcome: 'key_reused' | 'absent' | 'read_only' | 'not_connected' | 'limited' };

export interface FinishSend {
  id: string;
  /** Vínculo em que o envio foi feito. */
  linkName: string;
  /** Identificador devolvido pela integração na confirmação. */
  externalId: string;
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
  /**
   * Muda a retenção (1 a 180 dias) se o acesso ainda vale. Ao aumentar, antes apaga o que já passou do
   * prazo anterior: o que venceu não volta. `false`: acesso encerrado.
   */
  setRetention(accountId: string, days: number, access: Buffer, now: Date): Promise<boolean>;
  /** Apaga todo o conteúdo da conta (inclusive o selado); preserva conexão, retenção, aceite e avisos. */
  erase(accountId: string, access: Buffer, now: Date): Promise<boolean>;
  /** Conversas, da mais recente para a mais antiga, só do selo e do prazo vigentes. */
  conversations(accountId: string, page: Page, now: Date): Promise<Paged<ConversationItem>>;
  /** Mensagens da conversa, das mais novas; conversa ausente ou alheia: `undefined`. */
  messages(accountId: string, conversationId: string, page: Page, now: Date): Promise<Paged<MessageItem> | undefined>;
  /** Contatos de conversa individual, na ordem das conversas. */
  contacts(accountId: string, page: Page, now: Date, manualOnly?: boolean): Promise<Paged<ContactItem>>;
  /** Mensagens com mídia (todas, ou só do tipo), das mais novas. */
  media(accountId: string, kind: MessageKind | undefined, page: Page, now: Date): Promise<Paged<MediaItem>>;
  /** Arquivo da imagem guardada; ausente, vencida ou alheia: `undefined`. */
  image(accountId: string, messageId: string, now: Date): Promise<{ mime: string; data: Buffer } | undefined>;
  /** Grava a linha `sending` de um envio manual, ou devolve a existente da mesma chave. */
  beginSend(input: BeginSend): Promise<SendStart>;
  /**
   * Confirma o envio: `sent` com o identificador, fundindo o aviso `fromMe` já guardado. Selo ou
   * vínculo mudados desde o início: apaga a linha (`dropped`).
   */
  finishSend(input: FinishSend): Promise<'sent' | 'dropped'>;
  /** `sending` passa a `failed` ou `unconfirmed`; nenhuma outra transição. */
  failSend(messageId: string, state: 'failed' | 'unconfirmed', error: SendError | null): Promise<void>;
  /**
   * Um passo do descarte (uma transação por conexão e lote de até 1.000 linhas). Devolve quanto
   * trabalho fez; o serviço repete até 0.
   */
  purge(now: Date): Promise<number>;
  /** Gatilho e histórico das 24 h anteriores, só para o contexto do provedor (006); ausente: `undefined`. */
  contextMessages(triggerMessageId: string): Promise<{ trigger: ContextRow; history: ContextRow[] } | undefined>;
  /** Nome obtido do grupo da conexão com esse vínculo; sem a conversa, nada muda. */
  setGroupName(linkName: string, groupJid: string, name: string, now: Date): Promise<void>;
}

/** Ponto de pausa somente para testes de concorrência (research R9). */
export interface Hooks {
  at(point: 'collect:locked' | 'deactivate:locked' | (string & {})): Promise<void> | void;
}
