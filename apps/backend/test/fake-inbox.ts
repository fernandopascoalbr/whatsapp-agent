/** Ingestão da caixa de entrada em memória: as mesmas regras do PostgreSQL, sem as travas. */
import { randomUUID } from 'node:crypto';
import {
  CURRENT_ACCEPT_VERSION,
  IMAGE_QUOTA_BYTES,
  type InboundMessage,
  type InboxStore,
} from '../src/storage/index.js';

const HOUR = 3_600_000;

/** O que a coleta lê e muda em cada conexão. */
export interface Settings {
  acceptedVersion: number | null;
  acceptedAt: Date | null;
  collectFrom: Date | null;
  seal: number;
  retentionDays: number;
  sealedAt: Date | null;
}

export interface FakeContact {
  id: string;
  connection: object;
  seal: number;
  number: string;
  name: string | null;
}

export interface FakeConversation {
  id: string;
  connection: object;
  seal: number;
  contactId: string | null;
  groupJid: string | null;
  groupName: string | null;
  groupNameAt: Date | null;
  lastAt: Date;
}

export interface FakeMessage {
  id: string;
  connection: object;
  conversationId: string;
  seal: number;
  externalId: string;
  at: Date;
  origin: 'received' | 'phone';
  kind: string;
  text: string | null;
  textTruncated: boolean;
  authorName: string | null;
  authorNumber: string | null;
  mediaBytes: number | null;
  mediaState: 'stored' | 'not_stored' | null;
  mediaReason: string | null;
  imageMime: string | null;
  imageBytes: number | null;
  image: Buffer | null;
}

export const emptySettings = (): Settings => ({
  acceptedVersion: null,
  acceptedAt: null,
  collectFrom: null,
  seal: 0,
  retentionDays: 30,
  sealedAt: null,
});

export class FakeInbox implements InboxStore {
  /** As configurações vivem nas conexões; o armazenamento falso liga este ponto a elas. */
  store!: InboxStore;

  contacts: FakeContact[] = [];
  conversations: FakeConversation[] = [];
  messages: FakeMessage[] = [];

  settings: InboxStore['settings'] = (accountId) => this.store.settings(accountId);
  accept: InboxStore['accept'] = (...args) => this.store.accept(...args);
  setGroupName: InboxStore['setGroupName'] = (...args) => this.store.setGroupName(...args);

  rename(connection: object, seal: number, jid: string, name: string, now: Date): void {
    const found = this.conversations.find(
      (item) => item.connection === connection && item.seal === seal && item.groupJid === jid,
    );
    if (found) Object.assign(found, { groupName: name, groupNameAt: now });
  }

  /**
   * Guarda a mensagem se a coleta está ativa. `repeated`: já existia, nada muda e o aviso não conta.
   * `connection` identifica a conexão; `linked` e `active` são o estado do vínculo e da conta.
   */
  collect(
    connection: object,
    settings: Settings,
    linked: boolean,
    active: boolean,
    message: InboundMessage,
    now: Date,
  ): { stored: boolean; repeated: boolean; needsGroupName?: string } {
    const collecting =
      linked &&
      active &&
      settings.acceptedVersion === CURRENT_ACCEPT_VERSION &&
      settings.collectFrom !== null &&
      message.rawAt >= settings.collectFrom;
    if (!collecting) return { stored: false, repeated: false };
    const { seal } = settings;
    const mine = (item: { connection: object; seal: number }) =>
      item.connection === connection && item.seal === seal;
    if (this.messages.some((item) => mine(item) && item.externalId === message.externalId)) {
      return { stored: false, repeated: true };
    }
    const at = message.rawAt < now ? message.rawAt : now;
    const { chat } = message;
    let conversation: FakeConversation | undefined;
    let needsGroupName: string | undefined;
    let author: [string | null, string | null] = [null, null];
    if (chat.kind === 'direct') {
      let contact = this.contacts.find((item) => mine(item) && item.number === chat.number);
      if (contact) contact.name = chat.name ?? contact.name;
      else {
        contact = { id: randomUUID(), connection, seal, number: chat.number, name: chat.name };
        this.contacts.push(contact);
      }
      const id = contact.id;
      conversation = this.conversations.find((item) => mine(item) && item.contactId === id);
      conversation ??= this.add({ connection, seal, contactId: id, groupJid: null, at });
    } else {
      author = [chat.authorName, chat.authorNumber];
      conversation = this.conversations.find((item) => mine(item) && item.groupJid === chat.jid);
      conversation ??= this.add({ connection, seal, contactId: null, groupJid: chat.jid, at });
      const named = conversation.groupNameAt;
      if (conversation.groupName === null || !named || now.getTime() - named.getTime() > HOUR) {
        needsGroupName = chat.jid;
      }
    }
    if (at > conversation.lastAt) conversation.lastAt = at;

    let mediaState: FakeMessage['mediaState'] = null;
    let mediaReason: string | null = null;
    let mediaBytes = message.mediaBytes;
    let image: Buffer | null = null;
    let imageMime: string | null = null;
    const given = message.image;
    if (given && 'reason' in given) {
      mediaState = 'not_stored';
      mediaReason = given.reason;
    } else if (given) {
      const used = this.messages
        .filter((item) => item.connection === connection && item.mediaState === 'stored')
        .reduce((sum, item) => sum + (item.imageBytes ?? 0), 0);
      if (used + given.data.length <= IMAGE_QUOTA_BYTES) {
        mediaState = 'stored';
        mediaBytes = given.data.length;
        image = given.data;
        imageMime = given.mime;
      } else {
        mediaState = 'not_stored';
        mediaReason = 'quota';
        mediaBytes ??= given.data.length;
      }
    }
    this.messages.push({
      id: randomUUID(),
      connection,
      conversationId: conversation.id,
      seal,
      externalId: message.externalId,
      at,
      origin: message.fromMe ? 'phone' : 'received',
      kind: message.kind,
      text: message.text,
      textTruncated: message.textTruncated,
      authorName: author[0],
      authorNumber: author[1],
      mediaBytes,
      mediaState,
      mediaReason,
      imageMime,
      imageBytes: image ? image.length : null,
      image,
    });
    return needsGroupName ? { stored: true, repeated: false, needsGroupName } : { stored: true, repeated: false };
  }

  private add(input: {
    connection: object;
    seal: number;
    contactId: string | null;
    groupJid: string | null;
    at: Date;
  }): FakeConversation {
    const conversation: FakeConversation = {
      id: randomUUID(),
      connection: input.connection,
      seal: input.seal,
      contactId: input.contactId,
      groupJid: input.groupJid,
      groupName: null,
      groupNameAt: null,
      lastAt: input.at,
    };
    this.conversations.push(conversation);
    return conversation;
  }
}
