import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

/**
 * O proxy resolve segmentos `..` antes de repassar: exige que o caminho continue sob /api/ depois
 * disso, para a rota de webhook do backend nunca ficar alcançável pelo navegador ou pelo host.
 */
const staysUnderApi = (url: string) =>
  new URL(`http://backend${url}`).pathname.startsWith('/api/');

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: true,
    port: 8080,
    strictPort: true,
    // Como na execução construída: mesma origem, sem CORS.
    cors: false,
    proxy: {
      // Somente /api/ é repassado.
      '^/api/': {
        target: 'http://backend:3000',
        // `false` responde 404 sem repassar.
        bypass: (request) => (staysUnderApi(request.url ?? '') ? undefined : false),
      },
    },
  },
  // A prévia serve só à suíte de navegador, que simula /api/: nada é repassado.
  preview: { proxy: {} },
  test: {
    environment: 'happy-dom',
    include: ['test/**/*.test.ts', 'test/**/*.test.tsx'],
    passWithNoTests: false,
  },
});
