import { useState } from 'react';
import { usePolling } from '../../shared/polling';
import { fetchHealth, type Health } from './api';

const LABELS = {
  available: 'disponível',
  unavailable: 'indisponível',
  unauthenticated: 'não autenticada',
  unknown: 'desconhecida',
};

export function StatusPanel() {
  const [health, setHealth] = useState<Health>();

  usePolling(async (isCurrent) => {
    const next = await fetchHealth();
    if (isCurrent()) setHealth(next);
  }, 10_000);

  return (
    <section aria-label="Estado das ligações">
      <h2>Estado</h2>
      <p data-testid="backend-status">Backend: {health ? LABELS[health.backend] : 'verificando'}</p>
      <p data-testid="integration-status">
        Integração de WhatsApp: {health ? LABELS[health.whatsappIntegration] : 'verificando'}
      </p>
    </section>
  );
}
