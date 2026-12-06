import { useState } from 'react';
import { type MessageKey, useI18n } from '../../shared/i18n';
import { usePolling } from '../../shared/polling';
import { Badge, type BadgeVariant, Card, CardTitle } from '../../shared/ui';
import { type Administrator, fetchHealth, type Health } from './api';

type State = Health['whatsappIntegration'] | Health['storage'];

const STATES: Record<State, { label: MessageKey; tone: BadgeVariant }> = {
  available: { label: 'state.available', tone: 'success' },
  unavailable: { label: 'state.unavailable', tone: 'destructive' },
  unauthenticated: { label: 'state.unauthenticated', tone: 'warning' },
  unknown: { label: 'state.unknown', tone: 'muted' },
};

interface Props {
  /** A existência do administrador, a cada consulta; o aviso é da moldura. */
  onAdministrator?: (administrator: Administrator) => void;
}

export function StatusPanel({ onAdministrator }: Props) {
  const { t } = useI18n();
  const [health, setHealth] = useState<Health>();

  usePolling(async (isCurrent) => {
    const next = await fetchHealth();
    if (!isCurrent()) return;
    setHealth(next);
    onAdministrator?.(next.administrator);
  }, 10_000);

  const line = (testId: string, message: MessageKey, value: State | undefined) => (
    <p data-testid={testId}>
      <Badge variant={value ? STATES[value].tone : 'muted'}>
        {t(message, { state: t(value ? STATES[value].label : 'state.checking') })}
      </Badge>
    </p>
  );

  return (
    <Card aria-label={t('status.region')}>
      <CardTitle>{t('status.heading')}</CardTitle>
      {line('backend-status', 'status.backend', health?.backend)}
      {line('integration-status', 'status.integration', health?.whatsappIntegration)}
      {line('storage-status', 'status.storage', health?.storage)}
      {/* Existir ou faltar não é estado de ligação: a linha só aparece quando não dá para saber. */}
      {health?.administrator === 'unknown' &&
        line('administrator-status', 'status.administrator', 'unknown')}
    </Card>
  );
}
