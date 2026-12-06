import { type FormEvent, useMemo, useState } from 'react';
import { type Alerts, describeFailure } from '../../shared/alerts';
import { RequestError, useAccountName } from '../../shared/api';
import { type MessageKey, useI18n } from '../../shared/i18n';
import { Alert, Button, Input, Label } from '../../shared/ui';
import {
  type AgentOverview,
  MAX_RANGES,
  MODES,
  type Mode,
  PROMPT_MAX,
  PROVIDERS,
  type Provider,
  saveAgent,
} from './api';
import { type Draft, timezones, toDrafts, toWindows, validTimezone } from './windows';

const DAYS: readonly MessageKey[] = [
  'agent.day.0',
  'agent.day.1',
  'agent.day.2',
  'agent.day.3',
  'agent.day.4',
  'agent.day.5',
  'agent.day.6',
];

const field =
  'min-h-11 w-full min-w-0 rounded-md border border-input bg-card px-3 py-2 text-base text-card-foreground md:min-h-9';

const MODEL_MAX = 100;
const length = (text: string) => Array.from(text).length;

/** Aba Configuração: provedor, modelo, modo, prompt, horários e liga/pausa. A validação espelha a do backend. */
export function AgentSettings({
  overview,
  alerts,
  onChanged,
}: {
  overview: AgentOverview;
  alerts: Alerts;
  onChanged: () => void;
}) {
  const { t, formatNumber } = useI18n();
  const account = useAccountName();
  const [enabled, setEnabled] = useState(overview.enabled);
  const [provider, setProvider] = useState<Provider>(overview.provider ?? 'anthropic');
  const [model, setModel] = useState(overview.model ?? '');
  const [mode, setMode] = useState<Mode>(overview.mode);
  const [prompt, setPrompt] = useState(overview.prompt ?? '');
  const [timezone, setTimezone] = useState(overview.timezone);
  const [days, setDays] = useState<Draft[][]>(() => toDrafts(overview.windows));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<MessageKey>();
  const [done, setDone] = useState<MessageKey>();
  const zones = useMemo(timezones, []);

  const touch = () => {
    setProblem(undefined);
    setDone(undefined);
  };
  const edit = (day: number, change: (ranges: Draft[]) => Draft[]) => {
    touch();
    setDays((current) => current.map((ranges, i) => (i === day ? change(ranges) : ranges)));
  };
  const dayName = (day: number) => t(DAYS[day] as MessageKey);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setDone(undefined);
    if (length(prompt) > PROMPT_MAX) return setProblem('agent.settings.promptTooLong');
    if (!validTimezone(timezone)) return setProblem('agent.settings.timezoneInvalid');
    const windows = toWindows(days);
    if (!windows) return setProblem('agent.settings.windowsInvalid');
    if (length(model) > MODEL_MAX || model.includes('\0')) return setProblem('agent.settings.modelInvalid');
    setProblem(undefined);
    setBusy(true);
    alerts.clear('action');
    try {
      await saveAgent(account, {
        enabled,
        provider,
        model: model.trim() === '' ? null : model.trim(),
        mode,
        prompt: prompt.trim() === '' ? null : prompt,
        timezone,
        windows,
      });
      setDone('agent.settings.saved');
      onChanged();
    } catch (failure) {
      if (failure instanceof RequestError) setProblem(describeFailure(failure));
      else alerts.handle('action', failure);
    } finally {
      setBusy(false);
    }
  }

  const state = overview.pausedReason ? 'agent.state.paused' : overview.enabled ? 'agent.state.on' : 'agent.state.off';
  return (
    <form
      method="post"
      onSubmit={submit}
      aria-label={t('agent.settings.region')}
      className="flex flex-col items-start gap-3"
    >
      <p className="text-sm" data-testid="agent-state">
        {t(state)}
        {overview.pausedReason ? ` ${t(`agent.paused.${overview.pausedReason}`)}` : ''}
      </p>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          className="size-11 shrink-0 md:size-5"
          checked={enabled}
          disabled={!overview.accepted && !overview.enabled}
          onChange={(event) => {
            touch();
            setEnabled(event.target.checked);
          }}
        />
        {t('agent.settings.enabled')}
      </label>
      {!overview.accepted && <p className="text-xs text-muted-foreground">{t('agent.settings.needAccept')}</p>}
      <Label className="w-full max-w-xs">
        {t('agent.settings.provider')}
        <select
          className={field}
          value={provider}
          onChange={(event) => {
            touch();
            setProvider(event.target.value as Provider);
          }}
        >
          {PROVIDERS.map((name) => (
            <option key={name} value={name}>
              {t(`agent.provider.${name}`)}
            </option>
          ))}
        </select>
      </Label>
      <Label className="w-full max-w-xs">
        {t('agent.settings.model')}
        <Input
          type="text"
          value={model}
          onChange={(event) => {
            touch();
            setModel(event.target.value);
          }}
        />
      </Label>
      <p className="text-xs text-muted-foreground">
        {t('agent.settings.modelHint', { model: overview.defaults.model[provider] })}
      </p>
      <Label className="w-full max-w-xs">
        {t('agent.settings.mode')}
        <select
          className={field}
          value={mode}
          onChange={(event) => {
            touch();
            setMode(event.target.value as Mode);
          }}
        >
          {MODES.map((name) => (
            <option key={name} value={name}>
              {t(`agent.mode.${name}`)}
            </option>
          ))}
        </select>
      </Label>
      <Label className="w-full max-w-xl">
        {t('agent.settings.prompt')}
        <textarea
          className={`${field} min-h-32`}
          value={prompt}
          aria-invalid={length(prompt) > PROMPT_MAX}
          onChange={(event) => {
            touch();
            setPrompt(event.target.value);
          }}
        />
      </Label>
      <p className="text-xs text-muted-foreground" data-testid="prompt-counter">
        {t('agent.settings.promptCounter', {
          count: formatNumber(length(prompt)),
          max: formatNumber(PROMPT_MAX),
        })}
        {prompt.trim() === '' ? ` ${t('agent.settings.promptDefault')}` : ''}
      </p>
      <Label className="w-full max-w-xs">
        {t('agent.settings.timezone')}
        <Input
          type="text"
          list="agent-timezones"
          value={timezone}
          aria-invalid={!validTimezone(timezone)}
          onChange={(event) => {
            touch();
            setTimezone(event.target.value);
          }}
        />
      </Label>
      <datalist id="agent-timezones">
        {zones.map((zone) => (
          <option key={zone} value={zone} />
        ))}
      </datalist>
      <fieldset className="flex w-full max-w-xl flex-col gap-2">
        <legend className="font-medium">{t('agent.settings.windows')}</legend>
        <p className="text-xs text-muted-foreground">
          {t('agent.settings.windowsHint', { max: formatNumber(MAX_RANGES) })}
        </p>
        {days.map((ranges, day) => (
          <div key={DAYS[day]} role="group" aria-label={dayName(day)} className="flex flex-col gap-1">
            <span className="text-sm font-medium">{dayName(day)}</span>
            {ranges.length === 0 && (
              <span className="text-xs text-muted-foreground">{t('agent.settings.dayOff')}</span>
            )}
            {ranges.map((range, index) => {
              const n = formatNumber(index + 1);
              const change = (part: 'start' | 'end') => (event: { target: { value: string } }) =>
                edit(day, (list) => list.map((r, i) => (i === index ? { ...r, [part]: event.target.value } : r)));
              return (
                <span key={`${DAYS[day]}-${n}`} className="flex flex-wrap items-end gap-2">
                  <Label>
                    {t('agent.settings.start', { day: dayName(day), n })}
                    <Input type="text" inputMode="numeric" className="w-24" value={range.start} onChange={change('start')} />
                  </Label>
                  <Label>
                    {t('agent.settings.end', { day: dayName(day), n })}
                    <Input type="text" inputMode="numeric" className="w-24" value={range.end} onChange={change('end')} />
                  </Label>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => edit(day, (list) => list.filter((_, i) => i !== index))}
                  >
                    {t('agent.settings.removeRange', { day: dayName(day), n })}
                  </Button>
                </span>
              );
            })}
            {ranges.length < MAX_RANGES && (
              <Button
                type="button"
                variant="secondary"
                className="self-start"
                onClick={() => edit(day, (list) => [...list, { start: '09:00', end: '18:00' }])}
              >
                {t('agent.settings.addRange', { day: dayName(day) })}
              </Button>
            )}
          </div>
        ))}
      </fieldset>
      <Button type="submit" aria-disabled={busy}>
        {t('agent.settings.save')}
      </Button>
      {problem && (
        <Alert role="alert" variant="destructive">
          {t(problem)}
        </Alert>
      )}
      {done && <Alert role="status">{t(done)}</Alert>}
    </form>
  );
}
