import { Test } from '@nestjs/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { AgentModule } from '../src/features/agent/index.js';
import { AI_PROVIDER, type AiClient } from '../src/integrations/ai-provider/index.js';
import { loadConfig } from '../src/shared/config.js';
import { ConfigModule } from '../src/shared/config.module.js';
import { StorageModule } from '../src/storage/index.js';
import { FakeStorage } from './fake-storage.js';
import { LocalProviderServer } from './ai-local-server.js';
import { testEnv } from './test-env.js';

const server = new LocalProviderServer();
beforeAll(() => server.start());
afterAll(() => server.stop());
afterEach(() => vi.unstubAllGlobals());

async function resolve(env: NodeJS.ProcessEnv): Promise<AiClient> {
  const config = loadConfig(testEnv(env));
  const moduleRef = await Test.createTestingModule({
    imports: [ConfigModule.forRoot(config), StorageModule.forRoot(config, new FakeStorage()), AgentModule],
  }).compile();
  return moduleRef.get<AiClient>(AI_PROVIDER);
}

describe('ligação do provedor ao módulo', () => {
  it('a URL de teste vale quando definida', async () => {
    const provider = await resolve({ AI_ANTHROPIC_BASE_URL: server.url, AI_OPENAI_BASE_URL: server.url });
    await provider.validate('anthropic', 'tok');
    await provider.validate('openai', 'tok');
    expect(server.seen.map((s) => s.url)).toEqual(['/v1/models?limit=1', '/v1/models']);
  });

  it('sem as variáveis, o endereço é o fixo do provedor', async () => {
    const urls: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      urls.push(url);
      return new Response('{}', { status: 200 });
    });
    const provider = await resolve({});
    await provider.validate('anthropic', 'tok');
    await provider.validate('openai', 'tok');
    expect(urls).toEqual(['https://api.anthropic.com/v1/models?limit=1', 'https://api.openai.com/v1/models']);
  });
});
