import { useState } from 'react';
import type { Alerts } from '../../shared/alerts';
import { useAccountName } from '../../shared/api';
import { useI18n } from '../../shared/i18n';
import { Button } from '../../shared/ui';
import { accept, type Overview } from './api';

/** Informação do aceite: sem ele (ou com versão antiga) a caixa de entrada não mostra nada mais. */
export function AcceptNotice({
  overview,
  alerts,
  onAccepted,
}: {
  overview: Overview;
  alerts: Alerts;
  onAccepted: () => void;
}) {
  const { t, formatNumber } = useI18n();
  const account = useAccountName();
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    alerts.clear('action');
    try {
      await accept(account, overview.policyVersion);
    } catch (failure) {
      alerts.handle('action', failure);
    } finally {
      setBusy(false);
    }
    onAccepted();
  }

  return (
    <section aria-label={t('inbox.notice.region')} className="flex flex-col gap-2">
      <h4 className="font-semibold">{t('inbox.notice.heading')}</h4>
      <ul className="list-disc pl-5 text-sm">
        <li>{t('inbox.notice.collect')}</li>
        <li>{t('inbox.notice.retention', { days: formatNumber(overview.retentionDays) })}</li>
        <li>{t('inbox.notice.access')}</li>
      </ul>
      <Button className="self-start" onClick={submit} disabled={busy}>
        {t('inbox.notice.accept')}
      </Button>
    </section>
  );
}
