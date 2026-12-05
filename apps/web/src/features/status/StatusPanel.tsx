import { useState } from 'react';
import { type MessageKey, useI18n } from '../../shared/i18n';
import { usePolling } from '../../shared/polling';
import { fetchHealth, type Health } from './api';

const LABELS: Record<Health['whatsappIntegration'], MessageKey> = {
  available: 'state.available',
  unavailable: 'state.unavailable',
  unauthenticated: 'state.unauthenticated',
  unknown: 'state.unknown',
};

export function StatusPanel() {
  const { t } = useI18n();
  const [health, setHealth] = useState<Health>();

  usePolling(async (isCurrent) => {
    const next = await fetchHealth();
    if (isCurrent()) setHealth(next);
  }, 10_000);

  const label = (value: Health['whatsappIntegration'] | undefined) =>
    t(value ? LABELS[value] : 'state.checking');

  return (
    <section aria-label={t('status.region')}>
      <h2>{t('status.heading')}</h2>
      <p data-testid="backend-status">{t('status.backend', { state: label(health?.backend) })}</p>
      <p data-testid="integration-status">
        {t('status.integration', { state: label(health?.whatsappIntegration) })}
      </p>
      <p data-testid="storage-status">{t('status.storage', { state: label(health?.storage) })}</p>
    </section>
  );
}
