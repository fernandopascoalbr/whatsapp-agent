import { type FormEvent, useEffect, useRef, useState } from 'react';
import { describeFailure } from '../../shared/alerts';
import { AccountChangedError, RequestError, UnauthorizedError, useAccountName } from '../../shared/api';
import { type MessageKey, useI18n } from '../../shared/i18n';
import { Alert, Button, Input, Label } from '../../shared/ui';
import { changePassword } from './api';

const EMPTY = { current: '', next: '', confirmation: '' };

/** Nesta rota, `BAD_REQUEST` é uma senha atual fora dos limites: não pode ser a correta. */
const describeRefusal = (failure: unknown): MessageKey =>
  failure instanceof RequestError && failure.status === 400 && failure.code === 'BAD_REQUEST'
    ? 'error.currentPasswordIncorrect'
    : describeFailure(failure);

const FIELDS = [
  ['current', 'password.current', 'current-password'],
  ['next', 'password.new', 'new-password'],
  ['confirmation', 'password.confirm', 'new-password'],
] as const;

interface Props {
  onChanged: () => void;
  /** O acesso acabou; com mensagem quando foi o limite de tentativas. */
  onEnded: (notice?: MessageKey) => void;
  /** O acesso é de outra conta que a da tela. */
  onAccountChanged: () => void;
}

export function ChangePassword({ onChanged, onEnded, onAccountChanged }: Props) {
  const { t } = useI18n();
  const account = useAccountName();
  const [values, setValues] = useState(EMPTY);
  const [error, setError] = useState<MessageKey>();
  const [changed, setChanged] = useState(false);
  const [busy, setBusy] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const { current, next, confirmation } = values;
    setValues(EMPTY);
    setChanged(false);
    if (next !== confirmation) return setError('password.mismatch');
    setError(undefined);
    setBusy(true);
    try {
      await changePassword(account, current, next);
      if (!mounted.current) return;
      setChanged(true);
      onChanged();
    } catch (failure) {
      if (!mounted.current) return;
      if (failure instanceof AccountChangedError) onAccountChanged();
      else if (failure instanceof UnauthorizedError) {
        onEnded(failure.code === 'ACCESS_ENDED' ? 'error.accessEnded' : undefined);
      } else setError(describeRefusal(failure));
    }
    setBusy(false);
  }

  return (
    <form method="post" onSubmit={submit} className="flex flex-col items-start gap-3">
      {FIELDS.map(([field, label, autoComplete]) => (
        <Label key={field} className="w-full">
          {t(label)}
          <Input
            type="password"
            autoComplete={autoComplete}
            value={values[field]}
            onChange={(event) => {
              const { value } = event.target;
              setValues((all) => ({ ...all, [field]: value }));
            }}
          />
        </Label>
      ))}
      <Button type="submit" aria-disabled={busy}>
        {t('password.submit')}
      </Button>
      {error && (
        <Alert role="alert" variant="destructive" className="w-full">
          {t(error)}
        </Alert>
      )}
      {changed && (
        <Alert role="status" className="w-full">
          {t('password.changed')}
        </Alert>
      )}
    </form>
  );
}
