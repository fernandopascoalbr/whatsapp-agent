// Suíte contra PostgreSQL real, executada por pnpm test:storage (infra/verify/storage.mjs).
import { defineConfig, mergeConfig } from 'vitest/config';
import base from './vitest.config.js';

export default mergeConfig(
  { plugins: base.plugins },
  defineConfig({
    test: {
      include: ['test-storage/**/*.test.ts'],
      passWithNoTests: false,
      // Um só banco: os arquivos não podem correr em paralelo.
      fileParallelism: false,
      testTimeout: 60_000,
      hookTimeout: 60_000,
    },
  }),
);
