import { useCallback } from 'react';
import { useAccountName } from '../../shared/api';
import { useI18n } from '../../shared/i18n';
import { Button } from '../../shared/ui';
import { type ContactItem, fetchContacts } from './api';
import { usePaged } from './usePaged';

const keyOf = (item: ContactItem) => item.id;

export function Contacts({
  onOpen,
  onFailure,
  onSuccess,
}: {
  onOpen: (conversationId: string) => void;
  onFailure: (failure: unknown) => void;
  onSuccess: () => void;
}) {
  const { t } = useI18n();
  const account = useAccountName();
  const load = useCallback((before?: string) => fetchContacts(account, before), [account]);
  const { items, hasMore, more } = usePaged(load, keyOf, 'contacts', onFailure, onSuccess);

  if (!items) return null;
  if (items.length === 0) {
    return <p className="text-sm text-muted-foreground">{t('inbox.empty.contacts')}</p>;
  }
  return (
    <>
      <ul className="flex flex-col gap-2">
        {items.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              onClick={() => onOpen(item.conversationId)}
              className="min-h-11 w-full cursor-pointer break-all rounded-md border border-input bg-card p-3 text-left"
            >
              {item.name ?? item.number ?? t('inbox.unnamed')}
            </button>
          </li>
        ))}
      </ul>
      {hasMore && (
        <Button variant="secondary" className="self-start" onClick={() => void more()}>
          {t('inbox.more')}
        </Button>
      )}
    </>
  );
}
