import { useCallback, useState } from 'react';
import type { Alerts } from '../../shared/alerts';
import { useAccountName } from '../../shared/api';
import { useI18n } from '../../shared/i18n';
import { usePolling } from '../../shared/polling';
import { Button } from '../../shared/ui';
import { AcceptNotice } from './AcceptNotice';
import { fetchOverview, type Overview } from './api';
import { Contacts } from './Contacts';
import { ConversationList } from './ConversationList';
import { Media } from './Media';
import { Settings } from './Settings';
import { Thread } from './Thread';
import type { ContactRef } from './Contacts';
import { REFRESH_MS } from '../../shared/paging';

const VIEWS = ['conversations', 'contacts', 'media', 'settings'] as const;
type View = (typeof VIEWS)[number];

/** Caixa de entrada: aceite, conversas, contatos e mídias. A falha da consulta vira alerta. */
export function InboxPanel({ alerts }: { alerts: Alerts }) {
  const { t } = useI18n();
  const account = useAccountName();
  const [overview, setOverview] = useState<Overview>();
  const [view, setView] = useState<View>('conversations');
  const [open, setOpen] = useState<{ id: string; group?: boolean; contact?: ContactRef }>();
  const { handle, clear } = alerts;

  const refresh = useCallback(
    async (isCurrent: () => boolean) => {
      try {
        const next = await fetchOverview(account);
        if (!isCurrent()) return;
        setOverview(next);
        clear('inbox');
      } catch (failure) {
        if (isCurrent()) handle('inbox', failure);
      }
    },
    [account, handle, clear],
  );
  usePolling(refresh, REFRESH_MS);

  const onFailure = useCallback((failure: unknown) => handle('inbox', failure), [handle]);
  const onSuccess = useCallback(() => clear('inbox'), [clear]);
  const accepted = overview?.accepted === true;

  return (
    <section aria-label={t('inbox.region')} className="flex flex-col gap-3">
      <h3 className="text-base font-semibold">{t('inbox.heading')}</h3>
      {overview && !accepted && (
        <AcceptNotice
          overview={overview}
          alerts={alerts}
          onAccepted={() => void refresh(() => true)}
        />
      )}
      {accepted && (
        <>
          {!overview.collecting && (
            <p className="text-sm text-muted-foreground">{t('inbox.notCollecting')}</p>
          )}
          <div role="group" aria-label={t('inbox.tabs')} className="flex flex-wrap gap-2">
            {VIEWS.map((name) => (
              <Button
                key={name}
                variant={view === name ? 'primary' : 'secondary'}
                aria-pressed={view === name}
                onClick={() => {
                  setView(name);
                  setOpen(undefined);
                }}
              >
                {t(`inbox.tab.${name}`)}
              </Button>
            ))}
          </div>
          {open ? (
            <Thread
              key={open.id}
              id={open.id}
              group={open.group}
              contact={open.contact}
              connected={overview.linkState === 'linked'}
              onBack={() => setOpen(undefined)}
              onFailure={onFailure}
              onSuccess={onSuccess}
            />
          ) : view === 'conversations' ? (
            <ConversationList onOpen={(id, group, contact) => setOpen({ id, group, contact })} onFailure={onFailure} onSuccess={onSuccess} />
          ) : view === 'contacts' ? (
            <Contacts onOpen={(id, contact) => setOpen({ id, contact })} onFailure={onFailure} onSuccess={onSuccess} />
          ) : view === 'settings' ? (
            <Settings overview={overview} alerts={alerts} onChanged={() => void refresh(() => true)} />
          ) : (
            <Media onOpen={(id) => setOpen({ id })} onFailure={onFailure} onSuccess={onSuccess} />
          )}
        </>
      )}
    </section>
  );
}
