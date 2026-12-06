import { useCallback, useState } from 'react';
import type { Alerts } from '../../shared/alerts';
import { useAccountName } from '../../shared/api';
import { useI18n } from '../../shared/i18n';
import { usePolling } from '../../shared/polling';
import { Button } from '../../shared/ui';
import { AgentNotice, PauseBanner } from './AgentNotice';
import { type AgentOverview, fetchAgent } from './api';
import { Drafts } from './Drafts';
import { Providers } from './Providers';
import { Runs } from './Runs';
import { AgentSettings } from './Settings';

const VIEWS = ['settings', 'providers', 'drafts', 'runs'] as const;
type View = (typeof VIEWS)[number];
const REFRESH_MS = 10_000;

/** Área do agente de IA: aviso e aceite, faixa de pausa e as abas. A falha da consulta vira alerta. */
export function AgentPanel({ alerts }: { alerts: Alerts }) {
  const { t } = useI18n();
  const account = useAccountName();
  const [overview, setOverview] = useState<AgentOverview>();
  const [view, setView] = useState<View>('settings');
  const { handle, clear } = alerts;

  const refresh = useCallback(
    async (isCurrent: () => boolean) => {
      try {
        const next = await fetchAgent(account);
        if (!isCurrent()) return;
        setOverview(next);
        clear('agent');
      } catch (failure) {
        if (isCurrent()) handle('agent', failure);
      }
    },
    [account, handle, clear],
  );
  usePolling(refresh, REFRESH_MS);
  const changed = useCallback(() => void refresh(() => true), [refresh]);
  const onFailure = useCallback((failure: unknown) => handle('agent', failure), [handle]);

  return (
    <section aria-label={t('agent.region')} className="flex flex-col gap-3">
      <h3 className="text-base font-semibold">{t('agent.heading')}</h3>
      {overview && (
        <>
          {!overview.accepted && <AgentNotice overview={overview} alerts={alerts} onChanged={changed} />}
          <PauseBanner overview={overview} alerts={alerts} onChanged={changed} />
          <div role="group" aria-label={t('agent.tabs')} className="flex flex-wrap gap-2">
            {VIEWS.map((name) => (
              <Button
                key={name}
                variant={view === name ? 'primary' : 'secondary'}
                aria-pressed={view === name}
                onClick={() => setView(name)}
              >
                {t(`agent.tab.${name}`)}
              </Button>
            ))}
          </div>
          {view === 'settings' ? (
            <AgentSettings overview={overview} alerts={alerts} onChanged={changed} />
          ) : view === 'providers' ? (
            <Providers onFailure={onFailure} onChanged={changed} />
          ) : view === 'drafts' ? (
            <Drafts onFailure={onFailure} onChanged={changed} />
          ) : (
            <Runs onFailure={onFailure} />
          )}
        </>
      )}
    </section>
  );
}
