import { Inject, Injectable } from '@nestjs/common';
import { ApiException } from '../../shared/safe-exception.filter.js';
import {
  type Cursor,
  type MessageKind,
  type Page,
  type Paged,
  STORAGE,
  type Storage,
} from '../../storage/index.js';
import { CURRENT_ACCEPT_VERSION } from './policy.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MEDIA_KINDS: readonly string[] = ['image', 'audio', 'video', 'document', 'sticker', 'location', 'contact'];
const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;
const bad = () => new ApiException(400, 'BAD_REQUEST');
const absent = () => new ApiException(404, 'NOT_FOUND');
const iso = (date: Date) => date.toISOString();

/** Cursor opaco: horário e identificador da última linha vista. */
const encode = (cursor: Cursor | null): string | null =>
  cursor ? Buffer.from(`${iso(cursor.at)}|${cursor.id}`).toString('base64url') : null;

function decode(text: string): Cursor {
  const [at, id, ...extra] = Buffer.from(text, 'base64url').toString().split('|');
  const date = new Date(at ?? '');
  if (extra.length > 0 || !id || !UUID.test(id) || Number.isNaN(date.getTime())) throw bad();
  return { at: date, id };
}

function pageOf(query: object): Page {
  const { limit, before } = query as { limit?: unknown; before?: unknown };
  if (limit !== undefined && (typeof limit !== 'string' || !/^[0-9]{1,4}$/.test(limit))) throw bad();
  if (before !== undefined && typeof before !== 'string') throw bad();
  const size = limit === undefined ? DEFAULT_LIMIT : Number(limit);
  if (size < 1) throw bad();
  return { limit: Math.min(size, MAX_LIMIT), ...(before === undefined ? {} : { before: decode(before) }) };
}

const listed = <T, U>(result: Paged<T>, item: (row: T) => U) => ({
  items: result.items.map(item),
  next: encode(result.next),
});

/** Quem pede: a conta e o hash do acesso dela. */
interface Requester {
  account: { id: string };
  token: Buffer;
}

/** Configurações e aceite da caixa de entrada da conta do acesso. */
@Injectable()
export class InboxService {
  constructor(@Inject(STORAGE) private readonly storage: Storage) {}

  async overview(accountId: string) {
    const settings = await this.storage.inbox.settings(accountId);
    const accepted = settings?.acceptedVersion === CURRENT_ACCEPT_VERSION;
    const linkState = settings?.linkState ?? null;
    return {
      policyVersion: CURRENT_ACCEPT_VERSION,
      accepted,
      collecting: accepted && linkState === 'linked' && settings?.collectFrom != null,
      retentionDays: settings?.retentionDays ?? 30,
      sealedAt: settings?.sealedAt?.toISOString() ?? null,
      linkState,
    };
  }

  async accept({ account, token }: Requester, version: unknown): Promise<void> {
    if (!Number.isInteger(version)) throw new ApiException(400, 'BAD_REQUEST');
    if (version !== CURRENT_ACCEPT_VERSION) throw new ApiException(409, 'ACCEPT_VERSION_OUTDATED');
    if (!(await this.storage.inbox.accept(account.id, token, new Date()))) {
      throw new ApiException(401, 'UNAUTHORIZED');
    }
  }

  async setRetention({ account, token }: Requester, body: unknown): Promise<void> {
    const { days, confirm } = (body ?? {}) as { days?: unknown; confirm?: unknown };
    if (!Number.isInteger(days) || (days as number) < 1 || (days as number) > 180) throw bad();
    const current = (await this.storage.inbox.settings(account.id))?.retentionDays ?? 30;
    if ((days as number) < current && confirm !== true) throw new ApiException(409, 'CONFIRMATION_REQUIRED');
    if (!(await this.storage.inbox.setRetention(account.id, days as number, token, new Date()))) {
      throw new ApiException(401, 'UNAUTHORIZED');
    }
  }

  async erase({ account, token }: Requester, body: unknown): Promise<void> {
    if ((body as { confirm?: unknown } | null | undefined)?.confirm !== true) {
      throw new ApiException(409, 'CONFIRMATION_REQUIRED');
    }
    if (!(await this.storage.inbox.erase(account.id, token, new Date()))) {
      throw new ApiException(401, 'UNAUTHORIZED');
    }
  }

  async conversations(accountId: string, query: object) {
    const result = await this.storage.inbox.conversations(accountId, pageOf(query), new Date());
    return listed(result, (item) => ({ ...item, lastAt: iso(item.lastAt) }));
  }

  async messages(accountId: string, id: string, query: object) {
    if (!UUID.test(id)) throw absent();
    const result = await this.storage.inbox.messages(accountId, id, pageOf(query), new Date());
    if (!result) throw absent();
    return listed(result, (item) => ({ ...item, at: iso(item.at) }));
  }

  async contacts(accountId: string, query: object) {
    return listed(await this.storage.inbox.contacts(accountId, pageOf(query), new Date()), (item) => item);
  }

  async media(accountId: string, query: { kind?: unknown }) {
    const { kind } = query;
    if (kind !== undefined && (typeof kind !== 'string' || !MEDIA_KINDS.includes(kind))) throw bad();
    const result = await this.storage.inbox.media(accountId, kind as MessageKind | undefined, pageOf(query), new Date());
    return listed(result, (item) => ({ ...item, at: iso(item.at) }));
  }

  async image(accountId: string, id: string): Promise<{ mime: string; data: Buffer }> {
    if (!UUID.test(id)) throw absent();
    const found = await this.storage.inbox.image(accountId, id, new Date());
    if (!found) throw absent();
    return found;
  }
}
