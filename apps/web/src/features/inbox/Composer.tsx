import { type FormEvent, useRef, useState } from 'react';
import { AccountChangedError, RequestError, UnauthorizedError, useAccountName } from '../../shared/api';
import { describeFailure } from '../../shared/alerts';
import { type MessageKey, useI18n } from '../../shared/i18n';
import { Alert, Button, Label } from '../../shared/ui';
import { type MessageItem, sendText } from './api';

export const MAX_CODE_POINTS = 4096;

const newKey = () => globalThis.crypto.randomUUID();

/**
 * Campo de resposta de conversa individual. Uma chave UUID por tentativa: o clique duplo e a nova
 * tentativa depois de falha reutilizam a mesma chave (e o mesmo texto); texto novo, chave nova.
 */
export function Composer({
  id,
  onSent,
  onFailure,
}: {
  id: string;
  onSent: (message: MessageItem) => void;
  onFailure: (failure: unknown) => void;
}) {
  const { t, formatNumber } = useI18n();
  const account = useAccountName();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<MessageKey>();
  const [retry, setRetry] = useState(false);
  const attempt = useRef<{ key: string; text: string } | undefined>(undefined);
  const inFlight = useRef(false);

  const length = [...text].length;
  const tooLong = length > MAX_CODE_POINTS;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (inFlight.current) return;
    if (text.trim() === '') return;
    if (tooLong) {
      setProblem('inbox.compose.tooLong');
      return;
    }
    const current = attempt.current?.text === text ? attempt.current : { key: newKey(), text };
    attempt.current = current;
    inFlight.current = true;
    setBusy(true);
    setProblem(undefined);
    try {
      const message = await sendText(account, id, text, current.key);
      onSent(message);
      if (message.send?.state === 'failed') {
        // Falhou na integração: o texto fica, e repetir usa a mesma chave.
        setRetry(true);
      } else {
        attempt.current = undefined;
        setRetry(false);
        setText('');
      }
    } catch (failure) {
      if (failure instanceof RequestError) {
        setProblem(describeFailure(failure));
        // Chave já usada com outro texto ou limite: a chave não vale mais para repetir.
        if (failure.code === 'SEND_KEY_REUSED') attempt.current = undefined;
        setRetry(failure.status >= 500 || failure.status === 429);
      } else if (failure instanceof UnauthorizedError || failure instanceof AccountChangedError) {
        onFailure(failure);
      } else {
        // Prazo estourado ou rede: o resultado é desconhecido; repetir com a mesma chave é seguro.
        setProblem('inbox.send.unconfirmed');
        setRetry(true);
      }
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <form method="post" onSubmit={submit} className="flex flex-col items-start gap-2">
      <Label className="w-full">
        {t('inbox.compose.label')}
        <textarea
          className="min-h-20 w-full min-w-0 rounded-md border border-input bg-card px-3 py-2 text-base text-card-foreground"
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setProblem(undefined);
          }}
          aria-invalid={tooLong}
        />
      </Label>
      <p className="text-xs text-muted-foreground">
        {t('inbox.compose.count', {
          count: formatNumber(length),
          max: formatNumber(MAX_CODE_POINTS),
        })}
      </p>
      {problem && <Alert role="alert" variant="destructive">{t(problem)}</Alert>}
      <Button type="submit" aria-disabled={busy || text.trim() === ''}>
        {t(retry ? 'inbox.compose.retry' : 'inbox.compose.send')}
      </Button>
    </form>
  );
}
