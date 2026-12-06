import { Inject, Injectable } from '@nestjs/common';
import { ApiException } from '../../shared/safe-exception.filter.js';
import { STORAGE, type Storage } from '../../storage/index.js';
import { absent, bad, iso, listed, pageOf, UUID } from '../../shared/paging.js';
import { DraftsService } from './drafts.service.js';
import type { Requester } from './credentials.service.js';

const MAX_TEXT = 4096;
const unavailable = () => new ApiException(409, 'DRAFT_NOT_AVAILABLE');

/** Rascunhos e registro do agente da conta do acesso (FR-011, FR-016). Nunca devolve token nem prompt. */
@Injectable()
export class RecordsService {
  constructor(
    @Inject(STORAGE) private readonly storage: Storage,
    @Inject(DraftsService) private readonly service: DraftsService,
  ) {}

  async list(accountId: string, query: object) {
    const result = await this.storage.agent.listDrafts(accountId, pageOf(query), new Date());
    return listed(result, (item) => ({ ...item, createdAt: iso(item.createdAt), expiresAt: iso(item.expiresAt) }));
  }

  async runs(accountId: string, query: object) {
    const result = await this.storage.agent.listRuns(accountId, pageOf(query), new Date());
    return listed(result, (item) => ({ ...item, at: iso(item.at) }));
  }

  async approve(accountId: string, id: string, body: unknown) {
    if (!UUID.test(id)) throw absent();
    const text = (body as { text?: unknown } | null | undefined)?.text;
    if (text !== undefined && text !== null) {
      if (typeof text !== 'string' || text.trim() === '' || text.includes('\0') || Array.from(text).length > MAX_TEXT) {
        throw bad();
      }
    }
    const result = await this.service.approve(accountId, id, typeof text === 'string' ? text : undefined);
    switch (result.outcome) {
      case 'absent':
        throw absent();
      case 'sent':
      case 'failed': {
        if (result.refusal === 'limited') throw new ApiException(429, 'SEND_RATE_LIMIT');
        if (result.refusal === 'not_connected' || !result.item) throw new ApiException(409, 'SESSION_NOT_CONNECTED');
        return { ...result.item, at: iso(result.item.at) };
      }
      default:
        throw unavailable();
    }
  }

  async reject({ account, token }: Requester, id: string): Promise<void> {
    if (!UUID.test(id)) throw absent();
    const result = await this.service.reject(account.id, id, token);
    if (result === 'denied') throw new ApiException(401, 'UNAUTHORIZED');
    if (result === 'absent') throw absent();
    if (result === 'unavailable') throw unavailable();
  }
}
