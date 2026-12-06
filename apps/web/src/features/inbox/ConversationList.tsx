import { useCallback } from 'react';
import { useAccountName } from '../../shared/api';
import { useI18n } from '../../shared/i18n';
import { Badge, Button } from '../../shared/ui';
import { type ConversationItem, fetchConversations } from './api';
import type { ContactRef } from './Contacts';
import { kindKey } from './labels';
import { usePaged } from '../../shared/paging';

const keyOf = (item: ConversationItem) => item.id;

export function ConversationList({
  onOpen,
  onFailure,
  onSuccess,
}: {
  onOpen: (id: string, group: boolean, contact?: ContactRef) => void;
  onFailure: (failure: unknown) => void;
  onSuccess: () => void;
}) {
  const { t, formatDate } = useI18n();
  const account = useAccountName();
  const load = useCallback((before?: string) => fetchConversations(account, before), [account]);
  const { items, hasMore, more } = usePaged(load, keyOf, 'conversations', onFailure, onSuccess);

  if (!items) return null;
  if (items.length === 0) {
    return <p className="text-sm text-muted-foreground">{t('inbox.empty.conversations')}</p>;
  }
  return (
    <>
      <ul className="flex flex-col gap-2">
        {items.map((item) => {
          const kind = item.last && item.last.kind !== 'text' ? kindKey(item.last.kind) : undefined;
          return (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => onOpen(
                    item.id,
                    item.kind === 'group',
                    item.contactId ? { id: item.contactId, manual: item.manual === true } : undefined,
                  )}
                className="flex min-h-11 w-full cursor-pointer flex-col gap-1 rounded-md border border-input bg-card p-3 text-left"
              >
                <span className="flex flex-wrap items-center gap-2 font-medium">
                  <span className="break-all">{item.name ?? item.number ?? t('inbox.unnamed')}</span>
                  {item.kind === 'group' && <Badge>{t('inbox.group')}</Badge>}
                  {item.manual && <Badge>{t('inbox.manual')}</Badge>}
                </span>
                {item.last && (
                  <span className="break-words text-sm text-muted-foreground">
                    {kind ? t(kind) : item.last.text}
                  </span>
                )}
                {item.lastAt && (
                  <span className="text-xs text-muted-foreground">{formatDate(item.lastAt)}</span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
      {hasMore && (
        <Button variant="secondary" className="self-start" onClick={() => void more()}>
          {t('inbox.more')}
        </Button>
      )}
    </>
  );
}
