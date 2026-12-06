import { useCallback, useMemo, useState } from 'react';
import { RequestError, useAccountName } from '../../shared/api';
import { useI18n } from '../../shared/i18n';
import { Badge, Button } from '../../shared/ui';
import { fetchMessages, type MessageItem } from './api';
import { Composer } from './Composer';
import { kindKey, reasonKey, sendCauseKey } from './labels';
import { StoredImage } from './StoredImage';
import { usePaged } from './usePaged';

const keyOf = (item: MessageItem) => item.id;

function Body({ message, onFailure }: { message: MessageItem; onFailure: (f: unknown) => void }) {
  const { t, formatNumber } = useI18n();
  if (message.kind === 'text') {
    return (
      <>
        <p className="whitespace-pre-wrap break-words">{message.text}</p>
        {message.truncated && (
          <p className="text-xs text-muted-foreground">{t('inbox.truncated')}</p>
        )}
      </>
    );
  }
  const label = kindKey(message.kind);
  return (
    <>
      {message.image?.state === 'stored' ? (
        <StoredImage messageId={message.id} size={message.image} onFailure={onFailure} />
      ) : message.image ? (
        <p className="text-sm">
          {t('inbox.image.notStored', { reason: t(reasonKey(message.image.reason)) })}
        </p>
      ) : (
        <p className="text-sm">{label && t(label)}</p>
      )}
      {message.bytes !== null && !message.image && (
        <p className="text-xs text-muted-foreground">
          {t('inbox.bytes', { size: formatNumber(message.bytes) })}
        </p>
      )}
      {message.text && <p className="whitespace-pre-wrap break-words text-sm">{message.text}</p>}
    </>
  );
}

/** Conversa aberta: mensagens mais antigas por partes; campo de resposta só em conversa individual. */
export function Thread({
  id,
  group,
  connected,
  onBack,
  onFailure,
  onSuccess,
}: {
  id: string;
  group: boolean | undefined;
  connected: boolean;
  onBack: () => void;
  onFailure: (failure: unknown) => void;
  onSuccess: () => void;
}) {
  const { t, formatDate } = useI18n();
  const account = useAccountName();
  const [gone, setGone] = useState(false);
  const load = useCallback((before?: string) => fetchMessages(account, id, before), [account, id]);
  const fail = useCallback(
    (failure: unknown) => {
      if (failure instanceof RequestError && failure.status === 404) setGone(true);
      else onFailure(failure);
    },
    [onFailure],
  );
  const { items: polled, hasMore, more } = usePaged(load, keyOf, id, fail, onSuccess);
  // Mensagens enviadas aqui aparecem na hora; a consulta seguinte traz a versão do servidor.
  const [sent, setSent] = useState<MessageItem[]>([]);
  const items = useMemo(() => {
    if (!polled) return polled;
    const known = new Set(polled.map(keyOf));
    return [...sent.filter((m) => !known.has(m.id)).reverse(), ...polled];
  }, [polled, sent]);
  // Grupo: o da lista, ou, vindo de contatos e mídias, o que as mensagens revelam (autor).
  const isGroup = group ?? items?.some((m) => m.authorName !== null || m.authorNumber !== null);

  return (
    <section className="flex flex-col gap-2">
      <Button variant="secondary" className="self-start" onClick={onBack}>
        {t('inbox.back')}
      </Button>
      {gone ? (
        <p role="status">{t('inbox.unavailable')}</p>
      ) : (
        items && (
          <>
            {isGroup && <p className="text-sm text-muted-foreground">{t('inbox.readOnly')}</p>}
            {hasMore && (
              <Button variant="secondary" className="self-start" onClick={() => void more()}>
                {t('inbox.older')}
              </Button>
            )}
            {items.length === 0 && (
              <p className="text-sm text-muted-foreground">{t('inbox.empty.messages')}</p>
            )}
            <ol className="flex flex-col gap-2">
              {[...items].reverse().map((message) => (
                <li
                  key={message.id}
                  className="flex flex-col gap-1 rounded-md border border-input bg-card p-3"
                >
                  <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    {message.origin === 'received' && isGroup && (
                      <span className="break-all font-medium">
                        {message.authorName ?? message.authorNumber ?? t('inbox.unnamed')}
                      </span>
                    )}
                    {message.origin === 'phone' && <Badge>{t('inbox.origin.phone')}</Badge>}
                    {message.origin === 'platform' && <Badge>{t('inbox.origin.platform')}</Badge>}
                    {message.origin === 'agent' && <Badge>{t('inbox.origin.agent')}</Badge>}
                    <span>{formatDate(message.at)}</span>
                  </span>
                  <Body message={message} onFailure={onFailure} />
                  {message.send && message.send.state !== 'sent' && (
                    <p className="text-xs">
                      {t(
                        message.send.state === 'sending'
                          ? 'inbox.send.sending'
                          : message.send.state === 'failed'
                            ? 'inbox.send.failed'
                            : 'inbox.send.unconfirmed',
                      )}
                      {message.send.error && ` ${t(sendCauseKey(message.send.error))}`}
                    </p>
                  )}
                </li>
              ))}
            </ol>
            {!isGroup && connected && (
              <Composer
                id={id}
                onSent={(message) => setSent((current) => [...current.filter((m) => m.id !== message.id), message])}
                onFailure={onFailure}
              />
            )}
          </>
        )
      )}
    </section>
  );
}
