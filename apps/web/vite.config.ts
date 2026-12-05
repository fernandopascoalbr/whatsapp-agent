import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    port: 8080,
    strictPort: true,
    // Como na execução construída: mesma origem, sem CORS.
    cors: false,
    // Somente /api/ é repassado; a rota de webhook do backend nunca fica alcançável pelo navegador.
    proxy: { '^/api/': { target: 'http://backend:3000' } },
  },
  test: {
    environment: 'happy-dom',
    include: ['test/**/*.test.tsx'],
    passWithNoTests: false,
  },
});
