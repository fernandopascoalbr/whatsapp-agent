import { Inject, Injectable } from '@nestjs/common';
import { ApiException } from '../../shared/safe-exception.filter.js';
import { type MessageKind, STORAGE, type Storage } from '../../storage/index.js';
import { absent, bad, iso, listed, pageOf, UUID } from '../../shared/paging.js';
import { CURRENT_ACCEPT_VERSION } from './policy.js';

const MEDIA_KINDS: readonly string[] = ['image', 'audio', 'video', 'document', 'sticker', 'location', 'contact'];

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
    const { manual } = query as { manual?: unknown };
    if (manual !== undefined && manual !== 'true' && manual !== 'false') throw bad();
    const result = await this.storage.inbox.contacts(accountId, pageOf(query), new Date(), manual === 'true');
    return listed(result, (item) => item);
  }

  /** Marca ou desmarca o contato como manual (FR-013); contato inexistente, de grupo ou alheio: `404`. */
  async setManual({ account, token }: Requester, contactId: string, manual: boolean): Promise<void> {
    if (!UUID.test(contactId)) throw absent();
    const result = await this.storage.agent.setManual(account.id, contactId, manual, token, new Date());
    if (result === 'denied') throw new ApiException(401, 'UNAUTHORIZED');
    if (result === 'absent') throw absent();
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
