/** Ingestão da caixa de entrada em memória: as mesmas regras do PostgreSQL, sem as travas. */
import { randomUUID } from 'node:crypto';
import {
  type BeginSend,
  type ContactItem,
  type ConversationItem,
  type FinishSend,
  CURRENT_ACCEPT_VERSION,
  IMAGE_QUOTA_BYTES,
  type InboundMessage,
  type InboxStore,
  type MediaItem,
  type MessageItem,
  type MessageKind,
  type Page,
  type Paged,
  type SendError,
  type SendStart,
} from '../src/storage/index.js';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const ADOPT_MS = 10 * 60_000;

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
  externalId: string | null;
  at: Date;
  origin: 'received' | 'phone' | 'platform' | 'agent';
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
  imageWidth: number | null;
  imageHeight: number | null;
  image: Buffer | null;
  sendState?: 'sending' | 'sent' | 'failed' | 'unconfirmed';
  sendError?: SendError | null;
  sendKey?: string | null;
  sendKeyAt?: Date | null;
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
  store!: Pick<InboxStore, 'settings' | 'accept' | 'setGroupName' | 'setRetention' | 'erase'> & {
    scope(accountId: string): { connection: object; settings: Settings } | undefined;
    scopeOf(connection: object): Settings | undefined;
  };

  people: FakeContact[] = [];
  threadRows: FakeConversation[] = [];
  saved: FakeMessage[] = [];

  /** Marca de contato manual (006): ligada ao agente falso pelo armazenamento falso. */
  manualOf: (accountId: string, number: string) => boolean = () => false;

  /** Contato de conversa individual legível da conta (para a marca manual). */
  directContact(accountId: string, contactId: string, now: Date): { number: string } | undefined {
    for (const thread of this.threads(accountId, now)) {
      const contact = this.people.find((other) => other.id === contactId && other.id === thread.contactId);
      if (contact) return { number: contact.number };
    }
    return undefined;
  }

  async contextMessages(triggerMessageId: string) {
    const trigger = this.saved.find((item) => item.id === triggerMessageId);
    if (!trigger) return undefined;
    const row = (m: FakeMessage) => ({ at: m.at, origin: m.origin, kind: m.kind, text: m.text });
    const history = this.saved
      .filter(
        (m) =>
          m.conversationId === trigger.conversationId && m !== trigger && m.at < trigger.at &&
          m.at.getTime() >= trigger.at.getTime() - DAY &&
          (m.origin === 'received' || !m.sendState || m.sendState === 'sent'),
      )
      .sort((a, b) => b.at.getTime() - a.at.getTime())
      .slice(0, 50);
    return { trigger: row(trigger), history: history.map(row) };
  }

  settings: InboxStore['settings'] = (accountId) => this.store.settings(accountId);
  accept: InboxStore['accept'] = (...args) => this.store.accept(...args);
  setGroupName: InboxStore['setGroupName'] = (...args) => this.store.setGroupName(...args);
  setRetention: InboxStore['setRetention'] = (...args) => this.store.setRetention(...args);
  erase: InboxStore['erase'] = (...args) => this.store.erase(...args);

  /** O descarte é feito na hora, sobre todas as conexões; o falso não tem lotes. */
  purge: InboxStore['purge'] = async (now) => {
    this.tidy(now);
    const before = this.saved.length + this.threadRows.length + this.people.length;
    this.saved = this.saved.filter((item) => !this.gone(item, now));
    const used = new Set(this.saved.map((item) => item.conversationId));
    this.threadRows = this.threadRows.filter((item) => used.has(item.id));
    const people = new Set(this.threadRows.map((item) => item.contactId));
    this.people = this.people.filter((item) => people.has(item.id));
    return before - (this.saved.length + this.threadRows.length + this.people.length);
  };

  /** Apaga as mensagens da conexão que passaram de `days` (usado ao aumentar a retenção). */
  expire(connection: object, days: number, now: Date): void {
    const cutoff = now.getTime() - days * DAY;
    this.saved = this.saved.filter((item) => item.connection !== connection || item.at.getTime() > cutoff);
  }

  /** Apaga todo o conteúdo da conexão, de qualquer selo. */
  wipe(connection: object): void {
    this.saved = this.saved.filter((item) => item.connection !== connection);
    this.threadRows = this.threadRows.filter((item) => item.connection !== connection);
    this.people = this.people.filter((item) => item.connection !== connection);
  }

  private gone(item: FakeMessage, now: Date): boolean {
    const settings = this.store.scopeOf(item.connection);
    return !settings || item.at.getTime() <= now.getTime() - settings.retentionDays * DAY;
  }

  /** Mensagens legíveis da conta: selo vigente e dentro do prazo. */
  private readable(accountId: string, now: Date) {
    const scope = this.store.scope(accountId);
    if (!scope) return { scope, messages: [] as FakeMessage[] };
    const cutoff = now.getTime() - scope.settings.retentionDays * DAY;
    const messages = this.saved.filter(
      (item) => item.connection === scope.connection && item.seal === scope.settings.seal && item.at.getTime() > cutoff,
    );
    return { scope, messages };
  }

  private threads(accountId: string, now: Date) {
    const { scope, messages } = this.readable(accountId, now);
    const live = new Set(messages.map((item) => item.conversationId));
    return this.threadRows
      .filter((item) => scope && item.connection === scope.connection && item.seal === scope.settings.seal && live.has(item.id))
      .sort(byRecent((item) => item.lastAt));
  }

  async conversations(accountId: string, page: Page, now: Date): Promise<Paged<ConversationItem>> {
    const { messages } = this.readable(accountId, now);
    const items = this.threads(accountId, now).map((item): ConversationItem => {
      const contact = this.people.find((other) => other.id === item.contactId);
      const last = messages.filter((m) => m.conversationId === item.id).sort(byRecent((m) => m.at))[0];
      return {
        id: item.id,
        kind: item.contactId ? 'direct' : 'group',
        name: contact ? contact.name : item.groupName,
        number: contact?.number ?? null,
        ...(contact ? { manual: this.manualOf(accountId, contact.number) } : {}),
        lastAt: item.lastAt,
        last: last ? { kind: last.kind as MessageKind, text: last.text?.slice(0, 200) ?? null, origin: last.origin } : null,
      };
    });
    return slice(items, page, (item) => item.lastAt, (item) => item.id);
  }

  async messages(accountId: string, conversationId: string, page: Page, now: Date) {
    if (!this.threads(accountId, now).some((item) => item.id === conversationId)) return undefined;
    const items = this.readable(accountId, now)
      .messages.filter((item) => item.conversationId === conversationId)
      .sort(byRecent((item) => item.at))
      .map(
        (item): MessageItem => ({
          id: item.id,
          origin: item.origin,
          kind: item.kind as MessageKind,
          text: item.text,
          truncated: item.textTruncated,
          at: item.at,
          authorName: item.authorName,
          authorNumber: item.authorNumber,
          bytes: item.mediaBytes,
          image: item.mediaState
            ? {
                state: item.mediaState,
                ...(item.mediaReason ? { reason: item.mediaReason } : {}),
                ...(item.imageWidth ? { width: item.imageWidth, height: item.imageHeight ?? 0 } : {}),
              }
            : null,
          send: sendOf(item),
        }),
      );
    return slice(items, page, (item) => item.at, (item) => item.id);
  }

  async contacts(accountId: string, page: Page, now: Date, manualOnly = false): Promise<Paged<ContactItem>> {
    const items = this.threads(accountId, now).flatMap((item) => {
      const contact = this.people.find((other) => other.id === item.contactId);
      const manual = contact ? this.manualOf(accountId, contact.number) : false;
      return contact && (!manualOnly || manual)
        ? [{ id: contact.id, conversationId: item.id, name: contact.name, number: contact.number, manual, lastAt: item.lastAt }]
        : [];
    });
    const result = slice(items, page, (item) => item.lastAt, (item) => item.conversationId);
    return {
      items: result.items.map(({ id, conversationId, name, number, manual }) => ({ id, conversationId, name, number, manual })),
      next: result.next,
    };
  }

  async media(accountId: string, kind: MessageKind | undefined, page: Page, now: Date): Promise<Paged<MediaItem>> {
    const items = this.readable(accountId, now)
      .messages.filter((item) => item.kind !== 'text' && item.kind !== 'unsupported' && (!kind || item.kind === kind))
      .sort(byRecent((item) => item.at))
      .map(
        (item): MediaItem => ({
          messageId: item.id,
          conversationId: item.conversationId,
          kind: item.kind as MessageKind,
          bytes: item.mediaBytes,
          caption: item.text,
          at: item.at,
          imageState: item.kind === 'image' ? item.mediaState : null,
        }),
      );
    return slice(items, page, (item) => item.at, (item) => item.messageId);
  }

  async image(accountId: string, messageId: string, now: Date) {
    const found = this.readable(accountId, now).messages.find((item) => item.id === messageId);
    return found?.image && found.imageMime ? { mime: found.imageMime, data: found.image } : undefined;
  }

  rename(connection: object, seal: number, jid: string, name: string, now: Date): void {
    const found = this.threadRows.find(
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
    if (this.saved.some((item) => mine(item) && item.externalId === message.externalId)) {
      return { stored: false, repeated: true };
    }
    const at = message.rawAt < now ? message.rawAt : now;
    const { chat } = message;
    let conversation: FakeConversation | undefined;
    let needsGroupName: string | undefined;
    let author: [string | null, string | null] = [null, null];
    if (chat.kind === 'direct') {
      let contact = this.people.find((item) => mine(item) && item.number === chat.number);
      if (contact) contact.name = chat.name ?? contact.name;
      else {
        contact = { id: randomUUID(), connection, seal, number: chat.number, name: chat.name };
        this.people.push(contact);
      }
      const id = contact.id;
      conversation = this.threadRows.find((item) => mine(item) && item.contactId === id);
      conversation ??= this.add({ connection, seal, contactId: id, groupJid: null, at });
    } else {
      author = [chat.authorName, chat.authorNumber];
      conversation = this.threadRows.find((item) => mine(item) && item.groupJid === chat.jid);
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
      const used = this.saved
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
    if (message.fromMe && chat.kind === 'direct' && message.kind === 'text' && message.text !== null) {
      const adopted = this.saved
        .filter(
          (item) =>
            mine(item) &&
            item.conversationId === conversation.id &&
            (item.origin === 'platform' || item.origin === 'agent') &&
            item.sendState === 'unconfirmed' &&
            item.externalId === null &&
            item.text === message.text &&
            item.at.getTime() >= now.getTime() - ADOPT_MS,
        )
        .sort((a, b) => a.at.getTime() - b.at.getTime())[0];
      if (adopted) {
        Object.assign(adopted, { externalId: message.externalId, sendState: 'sent', sendError: null });
        return needsGroupName ? { stored: true, repeated: false, needsGroupName } : { stored: true, repeated: false };
      }
    }
    this.saved.push({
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
      imageWidth: image && given && 'width' in given ? given.width : null,
      imageHeight: image && given && 'height' in given ? given.height : null,
      image,
    });
    return needsGroupName ? { stored: true, repeated: false, needsGroupName } : { stored: true, repeated: false };
  }

  /** Mesmas regras do PostgreSQL (research R8), sem as travas. */
  async beginSend(input: BeginSend): Promise<SendStart> {
    const scope = this.store.scope(input.accountId);
    const link = (scope?.connection as { link?: { name: string; state: string } } | undefined)?.link;
    if (!scope || link?.state !== 'linked' || link.name !== input.linkName) return { outcome: 'not_connected' };
    const thread = this.threads(input.accountId, input.now).find((item) => item.id === input.conversationId);
    if (!thread) return { outcome: 'absent' };
    const contact = this.people.find((item) => item.id === thread.contactId);
    if (!contact) return { outcome: 'read_only' };
    const { connection, settings } = scope;
    const existing = this.saved.find(
      (item) => item.connection === connection && item.seal === settings.seal && item.sendKey === input.key,
    );
    if (existing) {
      if (existing.text !== input.text || existing.conversationId !== input.conversationId) return { outcome: 'key_reused' };
      if (existing.sendState !== 'failed') return { outcome: 'existing', item: itemOf(existing) };
      Object.assign(existing, { sendState: 'sending', sendError: null, at: input.now });
      thread.lastAt = input.now > thread.lastAt ? input.now : thread.lastAt;
      return { outcome: 'started', id: existing.id, number: contact.number, item: itemOf(existing) };
    }
    if (!input.allow()) return { outcome: 'limited' };
    const row: FakeMessage = {
      id: randomUUID(), connection, conversationId: thread.id, seal: settings.seal, externalId: null,
      at: input.now, origin: input.origin ?? 'platform', kind: 'text', text: input.text, textTruncated: false,
      authorName: null, authorNumber: null, mediaBytes: null, mediaState: null, mediaReason: null,
      imageMime: null, imageBytes: null, imageWidth: null, imageHeight: null, image: null,
      sendState: 'sending', sendError: null, sendKey: input.key, sendKeyAt: input.now,
    };
    this.saved.push(row);
    thread.lastAt = input.now > thread.lastAt ? input.now : thread.lastAt;
    return { outcome: 'started', id: row.id, number: contact.number, item: itemOf(row) };
  }

  async finishSend({ id, linkName, externalId }: FinishSend): Promise<'sent' | 'dropped'> {
    const row = this.saved.find((item) => item.id === id);
    if (!row) return 'dropped';
    const link = (row.connection as { link?: { name: string } }).link;
    if (row.seal !== this.store.scopeOf(row.connection)?.seal || link?.name !== linkName) {
      this.saved = this.saved.filter((item) => item !== row);
      return 'dropped';
    }
    this.saved = this.saved.filter(
      (item) =>
        item === row ||
        !(item.connection === row.connection && item.seal === row.seal && item.externalId === externalId && item.origin === 'phone'),
    );
    if (row.sendState === 'sending' || row.sendState === 'unconfirmed') {
      Object.assign(row, { externalId, sendState: 'sent', sendError: null });
    }
    return 'sent';
  }

  async failSend(messageId: string, state: 'failed' | 'unconfirmed', error: SendError | null): Promise<void> {
    const row = this.saved.find((item) => item.id === messageId);
    if (row?.sendState === 'sending') Object.assign(row, { sendState: state, sendError: error });
  }

  /** Estados de envio que o descarte muda: chave com mais de 24 h e `sending` esquecida. */
  private tidy(now: Date): void {
    for (const item of this.saved) {
      if (item.sendKeyAt && item.sendKeyAt.getTime() <= now.getTime() - DAY) {
        item.sendKey = null;
        item.sendKeyAt = null;
      }
      if (item.sendState === 'sending' && item.at.getTime() <= now.getTime() - 10 * 60_000) item.sendState = 'unconfirmed';
    }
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
    this.threadRows.push(conversation);
    return conversation;
  }
}

const sendOf = (item: FakeMessage): MessageItem['send'] =>
  item.sendState ? { state: item.sendState, ...(item.sendError ? { error: item.sendError } : {}) } : null;

function itemOf(item: FakeMessage): MessageItem {
  return {
    id: item.id, origin: item.origin, kind: item.kind as MessageKind, text: item.text, truncated: item.textTruncated,
    at: item.at, authorName: item.authorName, authorNumber: item.authorNumber, bytes: item.mediaBytes,
    image: null, send: sendOf(item),
  };
}

/** Mais recente primeiro; empate pelo identificador. */
const byRecent =
  <T extends { id: string }>(at: (item: T) => Date) =>
  (a: T, b: T) =>
    at(b).getTime() - at(a).getTime() || (a.id < b.id ? 1 : -1);

function slice<T>(items: T[], page: Page, at: (item: T) => Date, id: (item: T) => string): Paged<T> {
  const from = page.before;
  const rest = from
    ? items.filter((item) => at(item) < from.at || (at(item).getTime() === from.at.getTime() && id(item) < from.id))
    : items;
  const taken = rest.slice(0, page.limit);
  const last = taken[taken.length - 1];
  return { items: taken, next: rest.length > page.limit && last ? { at: at(last), id: id(last) } : null };
}
