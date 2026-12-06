import { authorized, authorizedBlob } from '../../shared/api';
import { type Page, PAGE_SIZE } from '../../shared/paging';

export type { Page };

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
export const MEDIA_KINDS = [
  'image',
  'audio',
  'video',
  'document',
  'sticker',
  'location',
  'contact',
] as const;
export type MediaKind = (typeof MEDIA_KINDS)[number];

export interface Overview {
  policyVersion: number;
  accepted: boolean;
  collecting: boolean;
  retentionDays: number;
  sealedAt: string | null;
  linkState: string | null;
}

export interface ConversationItem {
  id: string;
  kind: 'direct' | 'group';
  name: string | null;
  number: string | null;
  /** Só nas conversas individuais (006). */
  contactId?: string;
  manual?: boolean;
  lastAt: string | null;
  last: { kind: MessageKind; text: string | null; origin: string } | null;
}

export interface MessageItem {
  id: string;
  origin: 'received' | 'phone' | 'platform' | 'agent';
  kind: MessageKind;
  text: string | null;
  truncated: boolean;
  at: string;
  authorName: string | null;
  authorNumber: string | null;
  bytes: number | null;
  image: {
    state: 'stored' | 'not_stored';
    reason?: string;
    width?: number;
    height?: number;
  } | null;
  send: { state: string; error?: string } | null;
}

export interface ContactItem {
  id: string;
  conversationId: string;
  name: string | null;
  number: string | null;
  manual?: boolean;
}

export interface MediaItem {
  messageId: string;
  conversationId: string;
  kind: MediaKind;
  bytes: number | null;
  caption: string | null;
  at: string;
  imageState: 'stored' | 'not_stored' | null;
}

const query = (before: string | undefined, extra: Record<string, string> = {}) => {
  const params = new URLSearchParams({ limit: String(PAGE_SIZE), ...extra });
  if (before) params.set('before', before);
  return params.toString();
};

const get = async <T>(path: string, account: string) => (await authorized(path, { account })) as T;

export const fetchOverview = (account: string) => get<Overview>('/api/inbox', account);

export const accept = (account: string, version: number) =>
  authorized('/api/inbox/accept', { account, method: 'POST', body: { version } });

export const fetchConversations = (account: string, before?: string) =>
  get<Page<ConversationItem>>(`/api/inbox/conversations?${query(before)}`, account);

export const fetchMessages = (account: string, id: string, before?: string) =>
  get<Page<MessageItem>>(
    `/api/inbox/conversations/${encodeURIComponent(id)}/messages?${query(before)}`,
    account,
  );

export const fetchContacts = (account: string, before?: string, manualOnly = false) =>
  get<Page<ContactItem>>(`/api/inbox/contacts?${query(before, manualOnly ? { manual: 'true' } : {})}`, account);

export const setManual = (account: string, contactId: string, manual: boolean) =>
  authorized(`/api/inbox/contacts/${encodeURIComponent(contactId)}/manual`, {
    account,
    method: manual ? 'PUT' : 'DELETE',
  });

export const fetchMedia = (account: string, kind: MediaKind | '', before?: string) =>
  get<Page<MediaItem>>(`/api/inbox/media?${query(before, kind ? { kind } : {})}`, account);

export const fetchImage = (account: string, messageId: string) =>
  authorizedBlob(`/api/inbox/images/${encodeURIComponent(messageId)}`, account);

/** Prazo total do envio manual (a integração pode levar até 20 s por tentativa). */
export const SEND_TIMEOUT_MS = 39_000;

export const sendText = (account: string, id: string, text: string, key: string) =>
  authorized(`/api/inbox/conversations/${encodeURIComponent(id)}/messages`, {
    account,
    method: 'POST',
    body: { text, key },
    timeoutMs: SEND_TIMEOUT_MS,
  }) as Promise<MessageItem>;

export const setRetention = (account: string, days: number, confirm: boolean) =>
  authorized('/api/inbox/retention', {
    account,
    method: 'PUT',
    body: confirm ? { days, confirm: true } : { days },
  });

export const eraseHistory = (account: string) =>
  authorized('/api/inbox/history', { account, method: 'DELETE', body: { confirm: true } });
