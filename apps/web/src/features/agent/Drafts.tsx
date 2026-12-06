import { useCallback, useRef, useState } from 'react';
import { describeFailure } from '../../shared/alerts';
import { RequestError, useAccountName } from '../../shared/api';
import { type MessageKey, useI18n } from '../../shared/i18n';
import { usePaged } from '../../shared/paging';
import { Alert, Button, Label } from '../../shared/ui';
import { approveDraft, DRAFT_MAX, type DraftItem, fetchDrafts, rejectDraft } from './api';

const keyOf = (item: DraftItem) => item.id;

/** Um rascunho: o texto editado vive aqui (a consulta periódica não o sobrescreve); uma ação por vez. */
function Draft({
  item,
  onDone,
  onFailure,
}: {
  item: DraftItem;
  onDone: () => void;
  onFailure: (failure: unknown) => void;
}) {
  const { t, formatDate } = useI18n();
  const account = useAccountName();
  const [text, setText] = useState(item.text);
  const [problem, setProblem] = useState<MessageKey>();
  const [done, setDone] = useState<MessageKey>();
  const busy = useRef(false);

  async function act(request: () => Promise<unknown>, success: MessageKey) {
    if (busy.current) return;
    busy.current = true;
    setProblem(undefined);
    try {
      await request();
      setDone(success);
      onDone();
    } catch (failure) {
      if (failure instanceof RequestError) {
        setProblem(describeFailure(failure));
        if (failure.code === 'DRAFT_NOT_AVAILABLE') onDone();
      } else onFailure(failure);
    } finally {
      busy.current = false;
    }
  }

  function approve() {
    const length = [...text].length;
    if (length < 1 || length > DRAFT_MAX) return setProblem('agent.drafts.invalid');
    return act(
      () => approveDraft(account, item.id, text === item.text ? undefined : text),
      'agent.drafts.approved',
    );
  }

  return (
    <li className="flex flex-col gap-2 rounded-md border border-input bg-card p-3">
      <Label>
        {t('agent.drafts.text')}
        <textarea
          rows={4}
          value={text}
          disabled={done !== undefined}
          onChange={(event) => {
            setText(event.target.value);
            setProblem(undefined);
          }}
          className="w-full rounded-md border border-input bg-background p-2 text-base"
        />
      </Label>
      <p className="text-xs text-muted-foreground">
        {t('agent.drafts.expires', { at: formatDate(item.expiresAt) })}
      </p>
      {problem && <Alert role="alert" variant="destructive">{t(problem)}</Alert>}
      {done ? (
        <p role="status" className="text-sm">
          {t(done)}
        </p>
      ) : (
        <span className="flex flex-wrap gap-2">
          <Button onClick={() => void approve()}>{t('agent.drafts.approve')}</Button>
          <Button
            variant="secondary"
            onClick={() => void act(() => rejectDraft(account, item.id), 'agent.drafts.rejected')}
          >
            {t('agent.drafts.reject')}
          </Button>
        </span>
      )}
    </li>
  );
}

/** Aba "Pendentes": rascunhos aguardando aprovação, consultados a cada 10 s enquanto a aba está aberta. */
export function Drafts({
  onFailure,
  onChanged,
}: {
  onFailure: (failure: unknown) => void;
  onChanged: () => void;
}) {
  const { t } = useI18n();
  const account = useAccountName();
  const load = useCallback((before?: string) => fetchDrafts(account, before), [account]);
  const { items, hasMore, more } = usePaged(load, keyOf, 'drafts', onFailure);

  if (!items) return null;
  return (
    <section aria-label={t('agent.drafts.region')} className="flex flex-col gap-2">
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('agent.drafts.empty')}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {items.map((item) => (
            <Draft key={item.id} item={item} onDone={onChanged} onFailure={onFailure} />
          ))}
        </ul>
      )}
      {hasMore && (
        <Button variant="secondary" className="self-start" onClick={() => void more()}>
          {t('agent.drafts.more')}
        </Button>
      )}
    </section>
  );
}
