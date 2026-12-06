import { useState } from 'react';
import { type Alerts } from '../../shared/alerts';
import { RequestError, useAccountName } from '../../shared/api';
import { useI18n } from '../../shared/i18n';
import { Alert, Button } from '../../shared/ui';
import { acceptAgent, type AgentOverview, resumeAgent } from './api';

/** Aviso de privacidade do agente (FR-014): sem aceite da versão vigente o agente não liga nem responde. */
export function AgentNotice({
  overview,
  alerts,
  onChanged,
}: {
  overview: AgentOverview;
  alerts: Alerts;
  onChanged: () => void;
}) {
  const { t } = useI18n();
  const account = useAccountName();
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (busy) return;
    setBusy(true);
    alerts.clear('action');
    try {
      await acceptAgent(account, overview.noticeVersion);
    } catch (failure) {
      alerts.handle('action', failure);
    } finally {
      setBusy(false);
    }
    onChanged();
  }

  return (
    <section aria-label={t('agent.notice.region')} className="flex flex-col gap-2">
      <h5 className="font-semibold">{t('agent.notice.heading')}</h5>
      <ul className="list-disc pl-5 text-sm">
        <li>{t('agent.notice.data')}</li>
        <li>{t('agent.notice.prompt')}</li>
        <li>{t('agent.notice.provider')}</li>
        <li>{t('agent.notice.purpose')}</li>
        <li>{t('agent.notice.cost')}</li>
        <li>{t('agent.notice.onBehalf')}</li>
        <li>{t('agent.notice.cancel')}</li>
      </ul>
      <Button className="self-start" onClick={submit} disabled={busy}>
        {t('agent.notice.accept')}
      </Button>
    </section>
  );
}

/** Faixa de pausa: o agente parou sozinho; a dona retoma depois de resolver o motivo. */
export function PauseBanner({
  overview,
  alerts,
  onChanged,
}: {
  overview: AgentOverview;
  alerts: Alerts;
  onChanged: () => void;
}) {
  const { t } = useI18n();
  const account = useAccountName();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(false);
  if (!overview.pausedReason) return null;

  async function resume() {
    if (busy) return;
    setBusy(true);
    setProblem(false);
    alerts.clear('action');
    try {
      await resumeAgent(account);
      onChanged();
    } catch (failure) {
      // 409 AGENT_NOT_READY: o motivo da pausa ainda não foi resolvido.
      if (failure instanceof RequestError && failure.status === 409) setProblem(true);
      else alerts.handle('action', failure);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label={t('agent.pause.region')} className="flex flex-col items-start gap-2">
      <Alert role="alert">
        {t('agent.pause.text', { reason: t(`agent.paused.${overview.pausedReason}`) })}
      </Alert>
      <Button onClick={resume} disabled={busy}>
        {t('agent.pause.resume')}
      </Button>
      {problem && <Alert role="alert" variant="destructive">{t('agent.pause.notReady')}</Alert>}
    </section>
  );
}
