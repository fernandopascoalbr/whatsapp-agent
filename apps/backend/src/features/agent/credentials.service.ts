import { Inject, Injectable } from '@nestjs/common';
import { AI_PROVIDER, type AiClient, ProviderError } from '../../integrations/ai-provider/index.js';
import { ApiException } from '../../shared/safe-exception.filter.js';
import { maskToken, type TokenCipher } from '../../shared/token-cipher.js';
import { type AiProvider, STORAGE, type Storage } from '../../storage/index.js';
import { TOKEN_CIPHER } from './tokens.js';

export const PROVIDERS: readonly AiProvider[] = ['anthropic', 'openai'];
const TOKEN_MIN = 8;
const TOKEN_MAX = 512;

/** Quem pede: a conta e o hash do acesso dela. */
export interface Requester {
  account: { id: string };
  token: Buffer;
}

/** Provedor do caminho: qualquer outro valor é `404`, como identificador inexistente. */
export function providerOf(value: string): AiProvider {
  const found = PROVIDERS.find((name) => name === value);
  if (!found) throw new ApiException(404, 'NOT_FOUND');
  return found;
}

/** Tokens dos provedores de IA (FR-001, FR-002): cifrados, mascarados e nunca devolvidos. */
@Injectable()
export class CredentialsService {
  constructor(
    @Inject(STORAGE) private readonly storage: Storage,
    @Inject(AI_PROVIDER) private readonly ai: AiClient,
    @Inject(TOKEN_CIPHER) private readonly cipher: TokenCipher | undefined,
  ) {}

  async list(accountId: string) {
    const stored = await this.storage.agent.credentials.list(accountId);
    const items = [];
    for (const { provider, mask, secret } of stored) {
      const readable = this.readable(accountId, provider, secret);
      if (!readable) await this.storage.agent.credentials.markUnreadable(accountId, provider, new Date());
      items.push({ provider, mask, state: readable ? ('ok' as const) : ('unreadable' as const) });
    }
    return { available: this.cipher !== undefined, items };
  }

  /** Valida no provedor antes de gravar: recusado ou inalcançável, nada é gravado. */
  async save({ account, token: access }: Requester, provider: AiProvider, body: unknown): Promise<void> {
    const token = (body as { token?: unknown } | null | undefined)?.token;
    if (typeof token !== 'string' || token.length < TOKEN_MIN || token.length > TOKEN_MAX || token.includes('\0')) {
      throw new ApiException(400, 'BAD_REQUEST');
    }
    if (!this.cipher) throw new ApiException(503, 'AI_KEY_MISSING');
    try {
      await this.ai.validate(provider, token);
    } catch (error) {
      if (!(error instanceof ProviderError)) throw error;
      if (error.reason === 'auth') throw new ApiException(422, 'AI_TOKEN_REJECTED');
      throw new ApiException(502, 'AI_PROVIDER_UNAVAILABLE');
    }
    const secret = this.cipher.seal(token, account.id, provider);
    const saved = await this.storage.agent.credentials.save(
      account.id,
      provider,
      secret,
      maskToken(token),
      access,
      new Date(),
    );
    if (!saved) throw new ApiException(401, 'UNAUTHORIZED');
  }

  async remove({ account, token }: Requester, provider: AiProvider): Promise<void> {
    if (!(await this.storage.agent.credentials.remove(account.id, provider, token, new Date()))) {
      throw new ApiException(401, 'UNAUTHORIZED');
    }
  }

  /** O token do provedor existe e a chave atual o abre (usado também pela retomada). */
  async usable(accountId: string, provider: AiProvider): Promise<boolean> {
    const secret = await this.storage.agent.credentials.find(accountId, provider);
    return secret !== undefined && this.readable(accountId, provider, secret);
  }

  private readable(accountId: string, provider: AiProvider, secret: Buffer): boolean {
    if (!this.cipher) return false;
    try {
      this.cipher.open(secret, accountId, provider);
      return true;
    } catch {
      return false;
    }
  }
}
