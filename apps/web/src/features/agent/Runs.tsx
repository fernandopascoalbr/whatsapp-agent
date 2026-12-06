import { useCallback } from 'react';
import { type MessageKey, useI18n } from '../../shared/i18n';
import { useAccountName } from '../../shared/api';
import { usePaged } from '../../shared/paging';
import { Badge, Button } from '../../shared/ui';
import { fetchRuns, type RunItem } from './api';

const keyOf = (item: RunItem) => item.id;

/** Aba "Registro": resultado de cada gatilho, sem texto, nome, número nem token. */
export function Runs({ onFailure }: { onFailure: (failure: unknown) => void }) {
  const { t, formatDate } = useI18n();
  const account = useAccountName();
  const load = useCallback((before?: string) => fetchRuns(account, before), [account]);
  const { items, hasMore, more } = usePaged(load, keyOf, 'runs', onFailure);

  if (!items) return null;
  return (
    <section aria-label={t('agent.runs.region')} className="flex flex-col gap-2">
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('agent.runs.empty')}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {items.map((item) => (
            <li
              key={item.id}
              className="flex flex-wrap items-center gap-2 rounded-md border border-input bg-card p-3 text-sm"
            >
              <Badge>{t(`agent.runs.state.${item.state}` as MessageKey)}</Badge>
              <span>{t(`agent.runs.mode.${item.mode}`)}</span>
              {item.reason && (
                <span>
                  {t('agent.runs.reason', { reason: t(`agent.runs.why.${item.reason}` as MessageKey) })}
                </span>
              )}
              <span className="text-xs text-muted-foreground">{formatDate(item.at)}</span>
            </li>
          ))}
        </ul>
      )}
      {hasMore && (
        <Button variant="secondary" className="self-start" onClick={() => void more()}>
          {t('agent.runs.more')}
        </Button>
      )}
    </section>
  );
}
