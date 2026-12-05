// pnpm test:browser: navegador real contra a aplicação construída, servida em loopback, com /api/
// simulado. Sem vídeo, rastro ou captura (plan "Orçamento de disco").
import { defineConfig } from '@playwright/test';

const PORT = 4179;
const baseURL = `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: 'browser',
  fullyParallel: true,
  forbidOnly: true,
  reporter: 'list',
  preserveOutput: 'never',
  use: {
    baseURL,
    browserName: 'chromium',
    headless: true,
    trace: 'off',
    video: 'off',
    screenshot: 'off',
  },
  webServer: {
    command: `pnpm exec vite build && pnpm exec vite preview --host 127.0.0.1 --port ${PORT} --strictPort`,
    url: baseURL,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
