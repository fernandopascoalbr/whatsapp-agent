// @vitest-environment node
import { describe, expect, it } from 'vitest';
import config from '../vite.config';

describe('servidor de desenvolvimento', () => {
  it('escuta na porta 8080 e repassa somente /api/ ao backend', () => {
    expect(config.server?.port).toBe(8080);
    expect(config.server?.host).toBe(true);
    expect(config.server?.proxy).toEqual({ '^/api/': { target: 'http://backend:3000' } });
  });

  it('não habilita CORS, como na execução construída', () => {
    expect(config.server?.cors).toBe(false);
  });
});
