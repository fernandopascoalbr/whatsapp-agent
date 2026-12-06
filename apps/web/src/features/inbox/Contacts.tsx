import { useCallback, useState } from 'react';
import { useAccountName } from '../../shared/api';
import { useI18n } from '../../shared/i18n';
import { Badge, Button, Label } from '../../shared/ui';
import { type ContactItem, fetchContacts, setManual } from './api';
import { usePaged } from '../../shared/paging';

const keyOf = (item: ContactItem) => item.id;

/** Contato de conversa individual e sua marca de resposta manual (006). */
export interface ContactRef {
  id: string;
  manual: boolean;
}

interface Props {
  onOpen: (conversationId: string, contact: ContactRef) => void;
  onFailure: (failure: unknown) => void;
  onSuccess: () => void;
}

/** Filtro de contatos manuais; mudar o filtro remonta a lista, que então consulta na hora. */
export function Contacts(props: Props) {
  const { t } = useI18n();
  const [onlyManual, setOnlyManual] = useState(false);
  return (
    <>
      <Label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={onlyManual}
          onChange={(event) => setOnlyManual(event.target.checked)}
          className="size-11 shrink-0 md:size-5"
        />
        {t('inbox.manual.filter')}
      </Label>
      <ContactList key={String(onlyManual)} onlyManual={onlyManual} {...props} />
    </>
  );
}

function ContactList({ onlyManual, onOpen, onFailure, onSuccess }: Props & { onlyManual: boolean }) {
  const { t } = useI18n();
  const account = useAccountName();
  // Marcas feitas aqui valem na hora; a consulta seguinte traz a versão do servidor.
  const [marks, setMarks] = useState<Record<string, boolean>>({});
  const load = useCallback(
    (before?: string) => fetchContacts(account, before, onlyManual),
    [account, onlyManual],
  );
  const { items, hasMore, more } = usePaged(
    load,
    keyOf,
    'contacts',
    onFailure,
    onSuccess,
  );

  async function toggle(item: ContactItem, manual: boolean) {
    try {
      await setManual(account, item.id, manual);
      setMarks((current) => ({ ...current, [item.id]: manual }));
    } catch (failure) {
      onFailure(failure);
    }
  }

  if (!items) return null;
  const shown = items.filter((item) => !onlyManual || (marks[item.id] ?? item.manual) !== false);
  return (
    <>
      {shown.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('inbox.empty.contacts')}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {shown.map((item) => {
            const manual = marks[item.id] ?? item.manual === true;
            const label = item.name ?? item.number ?? t('inbox.unnamed');
            return (
              <li key={item.id} className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => onOpen(item.conversationId, { id: item.id, manual })}
                  className="flex min-h-11 min-w-0 flex-1 cursor-pointer flex-wrap items-center gap-2 break-all rounded-md border border-input bg-card p-3 text-left"
                >
                  {label}
                  {manual && <Badge>{t('inbox.manual')}</Badge>}
                </button>
                <Button
                  variant="secondary"
                  aria-label={`${t(manual ? 'inbox.manual.unmark' : 'inbox.manual.mark')}: ${label}`}
                  onClick={() => void toggle(item, !manual)}
                >
                  {t(manual ? 'inbox.manual.unmark' : 'inbox.manual.mark')}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      {hasMore && (
        <Button variant="secondary" className="self-start" onClick={() => void more()}>
          {t('inbox.more')}
        </Button>
      )}
    </>
  );
}
