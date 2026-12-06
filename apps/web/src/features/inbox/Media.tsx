import { useCallback, useState } from 'react';
import { useAccountName } from '../../shared/api';
import { useI18n } from '../../shared/i18n';
import { Button } from '../../shared/ui';
import { fetchMedia, MEDIA_KINDS, type MediaItem, type MediaKind } from './api';
import { kindKey } from './labels';
import { StoredImage } from './StoredImage';
import { usePaged } from '../../shared/paging';

const keyOf = (item: MediaItem) => item.messageId;

function MediaList({
  kind,
  onOpen,
  onFailure,
  onSuccess,
}: {
  kind: MediaKind | '';
  onOpen: (conversationId: string) => void;
  onFailure: (failure: unknown) => void;
  onSuccess: () => void;
}) {
  const { t, formatDate, formatNumber } = useI18n();
  const account = useAccountName();
  const load = useCallback((before?: string) => fetchMedia(account, kind, before), [account, kind]);
  const { items, hasMore, more } = usePaged(load, keyOf, `media:${kind}`, onFailure, onSuccess);

  if (!items) return null;
  if (items.length === 0) {
    return <p className="text-sm text-muted-foreground">{t('inbox.empty.media')}</p>;
  }
  return (
    <>
      <ul className="flex flex-col gap-2">
        {items.map((item) => {
          const label = kindKey(item.kind);
          return (
            <li
              key={item.messageId}
              className="flex flex-col gap-1 rounded-md border border-input bg-card p-3"
            >
              <span className="font-medium">{label && t(label)}</span>
              {item.imageState === 'stored' && (
                <StoredImage messageId={item.messageId} onFailure={onFailure} />
              )}
              {item.bytes !== null && (
                <span className="text-sm">
                  {t('inbox.bytes', { size: formatNumber(item.bytes) })}
                </span>
              )}
              {item.caption && <span className="break-words text-sm">{item.caption}</span>}
              <span className="text-xs text-muted-foreground">{formatDate(item.at)}</span>
              <Button
                variant="secondary"
                className="self-start"
                onClick={() => onOpen(item.conversationId)}
              >
                {t('inbox.media.open')}
              </Button>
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

export function Media(props: {
  onOpen: (conversationId: string) => void;
  onFailure: (failure: unknown) => void;
  onSuccess: () => void;
}) {
  const { t } = useI18n();
  const [kind, setKind] = useState<MediaKind | ''>('');
  return (
    <>
      <div role="group" aria-label={t('inbox.media.filter')} className="flex flex-wrap gap-2">
        {(['', ...MEDIA_KINDS] as const).map((option) => {
          const label = option ? kindKey(option) : undefined;
          return (
            <Button
              key={option}
              variant={kind === option ? 'primary' : 'secondary'}
              aria-pressed={kind === option}
              onClick={() => setKind(option)}
            >
              {label ? t(label) : t('inbox.media.all')}
            </Button>
          );
        })}
      </div>
      <MediaList key={kind} kind={kind} {...props} />
    </>
  );
}
