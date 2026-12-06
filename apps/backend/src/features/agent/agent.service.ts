import { Inject, Injectable } from '@nestjs/common';
import { DEFAULT_MODELS, MAX_PROMPT_LENGTH } from '../../integrations/ai-provider/index.js';
import { ApiException } from '../../shared/safe-exception.filter.js';
import {
  AGENT_NOTICE_VERSION,
  type AgentMode,
  type ConfigInput,
  STORAGE,
  type Storage,
} from '../../storage/index.js';
import { CredentialsService, PROVIDERS, type Requester } from './credentials.service.js';
import { isValidTimezone, parseWindows } from './rules.js';

const MODES: readonly AgentMode[] = ['approval', 'automatic'];
const MODEL_MAX = 128;
const DEFAULT_WINDOWS = Array.from({ length: 7 }, () => [{ start: 0, end: 1440 }]);
const bad = () => new ApiException(400, 'BAD_REQUEST');
const notReady = () => new ApiException(409, 'AGENT_NOT_READY');
const denied = () => new ApiException(401, 'UNAUTHORIZED');
const length = (text: string) => Array.from(text).length;

/** Configuração e aceite do agente da conexão da conta (FR-004, FR-014, FR-021). */
@Injectable()
export class AgentService {
  constructor(
    @Inject(STORAGE) private readonly storage: Storage,
    @Inject(CredentialsService) private readonly credentials: CredentialsService,
  ) {}

  async overview(accountId: string) {
    const { config, pendingCount } = await this.storage.agent.config.settings(accountId);
    return {
      noticeVersion: AGENT_NOTICE_VERSION,
      accepted: config?.acceptedVersion === AGENT_NOTICE_VERSION,
      enabled: config?.enabled ?? false,
      pausedReason: config?.pausedReason ?? null,
      provider: config?.provider ?? null,
      model: config?.model ?? null,
      mode: config?.mode ?? 'approval',
      prompt: config?.prompt ?? null,
      usingDefaultPrompt: config?.prompt == null,
      timezone: config?.timezone ?? 'UTC',
      windows: config?.windows ?? DEFAULT_WINDOWS,
      defaults: { model: { ...DEFAULT_MODELS } },
      pendingCount,
    };
  }

  async save({ account, token }: Requester, body: unknown): Promise<void> {
    const input = this.parse(body);
    const result = await this.storage.agent.config.save(account.id, input, token, new Date());
    if (result === 'denied') throw denied();
    if (result === 'not_ready') throw notReady();
  }

  async accept({ account, token }: Requester, version: unknown): Promise<void> {
    if (!Number.isInteger(version)) throw bad();
    if (version !== AGENT_NOTICE_VERSION) throw new ApiException(409, 'ACCEPT_VERSION_OUTDATED');
    if (!(await this.storage.agent.config.accept(account.id, token, new Date()))) throw denied();
  }

  async resume({ account, token }: Requester): Promise<void> {
    const { config } = await this.storage.agent.config.settings(account.id);
    if (!config?.pausedReason || !config.provider) throw notReady();
    if (!(await this.credentials.usable(account.id, config.provider))) throw notReady();
    const result = await this.storage.agent.config.resume(account.id, token, new Date());
    if (result === 'denied') throw denied();
    if (result === 'not_ready') throw notReady();
  }

  private parse(body: unknown): ConfigInput {
    const b = (body ?? {}) as Record<string, unknown>;
    const { enabled, provider, model, mode, prompt, timezone } = b;
    if (typeof enabled !== 'boolean') throw bad();
    if (typeof provider !== 'string' || !PROVIDERS.some((name) => name === provider)) throw bad();
    if (typeof mode !== 'string' || !MODES.some((name) => name === mode)) throw bad();
    if (model !== undefined && model !== null && (typeof model !== 'string' || length(model) > MODEL_MAX)) throw bad();
    if (typeof model === 'string' && (model.trim() === '' || model.includes('\0'))) throw bad();
    if (prompt !== undefined && prompt !== null) {
      if (typeof prompt !== 'string' || length(prompt) > MAX_PROMPT_LENGTH || prompt.includes('\0')) throw bad();
    }
    if (typeof timezone !== 'string' || !isValidTimezone(timezone)) throw bad();
    const windows = parseWindows(b.windows);
    if (!windows) throw bad();
    return {
      enabled,
      provider: provider as ConfigInput['provider'],
      model: typeof model === 'string' ? model : null,
      mode: mode as AgentMode,
      prompt: typeof prompt === 'string' && prompt.trim() !== '' ? prompt : null,
      timezone,
      windows,
    };
  }
}
