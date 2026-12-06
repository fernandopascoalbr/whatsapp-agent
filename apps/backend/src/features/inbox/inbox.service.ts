import { Inject, Injectable } from '@nestjs/common';
import { ApiException } from '../../shared/safe-exception.filter.js';
import { STORAGE, type Storage } from '../../storage/index.js';
import { CURRENT_ACCEPT_VERSION } from './policy.js';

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
}
