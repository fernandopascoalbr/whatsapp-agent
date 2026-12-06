import { type FormEvent, useRef, useState } from 'react';
import { type Alerts, describeFailure } from '../../shared/alerts';
import { RequestError, useAccountName } from '../../shared/api';
import { type MessageKey, useI18n } from '../../shared/i18n';
import { Alert, Button, Input, Label } from '../../shared/ui';
import { eraseHistory, type Overview, setRetention } from './api';

export const MIN_DAYS = 1;
export const MAX_DAYS = 180;

type Pending = { kind: 'reduce'; days: number } | { kind: 'erase' };

/** Ajustes: retenção (reduzir exige confirmação), apagar tudo e o que a retenção não alcança. */
export function Settings({
  overview,
  alerts,
  onChanged,
}: {
  overview: Overview;
  alerts: Alerts;
  onChanged: () => void;
}) {
  const { t, formatNumber, formatDate } = useI18n();
  const account = useAccountName();
  const [value, setValue] = useState(String(overview.retentionDays));
  const [pending, setPending] = useState<Pending>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<MessageKey>();
  const [done, setDone] = useState<MessageKey>();
  const cancel = useRef<HTMLButtonElement>(null);

  const days = /^\d+$/.test(value.trim()) ? Number(value.trim()) : Number.NaN;
  const valid = Number.isInteger(days) && days >= MIN_DAYS && days <= MAX_DAYS;

  async function run(request: () => Promise<unknown>, success: MessageKey) {
    if (busy) return;
    setBusy(true);
    setProblem(undefined);
    setDone(undefined);
    alerts.clear('action');
    try {
      await request();
      setDone(success);
      onChanged();
    } catch (failure) {
      if (failure instanceof RequestError) setProblem(describeFailure(failure));
      else alerts.handle('action', failure);
    } finally {
      setBusy(false);
      setPending(undefined);
    }
  }

  function save(event: FormEvent) {
    event.preventDefault();
    setDone(undefined);
    if (!valid) {
      setProblem('inbox.settings.invalid');
      return;
    }
    setProblem(undefined);
    if (days < overview.retentionDays) {
      setPending({ kind: 'reduce', days });
      queueMicrotask(() => cancel.current?.focus());
    } else if (days > overview.retentionDays) {
      void run(() => setRetention(account, days, false), 'inbox.settings.saved');
    }
  }

  function ask(next: Pending) {
    setPending(next);
    queueMicrotask(() => cancel.current?.focus());
  }

  return (
    <section aria-label={t('inbox.settings.region')} className="flex flex-col gap-3">
      <p className="text-sm">
        {t('inbox.settings.promise', { days: formatNumber(overview.retentionDays) })}
      </p>
      <p className="text-sm text-muted-foreground">{t('inbox.settings.limit')}</p>
      {overview.sealedAt ? (
        <p className="text-sm">
          {t('inbox.settings.sealed', { date: formatDate(overview.sealedAt) })}
        </p>
      ) : null}
      {!pending && (
        <form method="post" onSubmit={save} className="flex flex-col items-start gap-2">
          <Label className="w-full max-w-xs">
            {t('inbox.settings.days')}
            <Input
              type="text"
              inputMode="numeric"
              value={value}
              aria-invalid={!valid}
              onChange={(event) => {
                setValue(event.target.value);
                setProblem(undefined);
                setDone(undefined);
              }}
            />
          </Label>
          <p className="text-xs text-muted-foreground">
            {t('inbox.settings.range', { min: formatNumber(MIN_DAYS), max: formatNumber(MAX_DAYS) })}
          </p>
          <Button type="submit" aria-disabled={busy}>
            {t('inbox.settings.save')}
          </Button>
        </form>
      )}
      {pending && (
        <div role="group" aria-label={t('inbox.settings.confirmRegion')} className="flex flex-col items-start gap-2">
          <p>
            {pending.kind === 'reduce'
              ? t('inbox.settings.confirmReduce', { days: formatNumber(pending.days) })
              : t('inbox.settings.confirmErase')}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              aria-disabled={busy}
              onClick={() =>
                void (pending.kind === 'reduce'
                  ? run(() => setRetention(account, pending.days, true), 'inbox.settings.saved')
                  : run(() => eraseHistory(account), 'inbox.settings.erased'))
              }
            >
              {t('inbox.settings.confirm')}
            </Button>
            <Button ref={cancel} variant="secondary" onClick={() => setPending(undefined)}>
              {t('inbox.settings.cancel')}
            </Button>
          </div>
        </div>
      )}
      {!pending && (
        <Button variant="secondary" className="self-start" onClick={() => ask({ kind: 'erase' })}>
          {t('inbox.settings.erase')}
        </Button>
      )}
      {problem && <Alert role="alert" variant="destructive">{t(problem)}</Alert>}
      {done && <Alert role="status">{t(done)}</Alert>}
    </section>
  );
}
