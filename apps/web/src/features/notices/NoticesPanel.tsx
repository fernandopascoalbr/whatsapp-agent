import { useState } from 'react';
import type { Alerts } from '../../shared/alerts';
import { useAccountName } from '../../shared/api';
import { useI18n } from '../../shared/i18n';
import { usePolling } from '../../shared/polling';
import { fetchNotices, type Notices } from './api';
import { NoticesTable } from './NoticesTable';

/** Avisos recebidos. A falha da consulta vira alerta, exibido pela composição. */
export function NoticesPanel({ alerts }: { alerts: Alerts }) {
  const { t } = useI18n();
  const account = useAccountName();
  const [notices, setNotices] = useState<Notices>();

  usePolling(async (isCurrent) => {
    try {
      const next = await fetchNotices(account);
      if (!isCurrent()) return;
      setNotices(next);
      alerts.clear('notices');
    } catch (failure) {
      if (isCurrent()) alerts.handle('notices', failure);
    }
  }, 5000);

  return (
    <>
      <h3 className="text-base font-semibold">{t('notices.heading')}</h3>
      {notices && <NoticesTable notices={notices} />}
    </>
  );
}
