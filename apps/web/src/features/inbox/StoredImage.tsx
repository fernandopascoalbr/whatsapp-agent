import { useEffect, useState } from 'react';
import { RequestError, useAccountName } from '../../shared/api';
import { useI18n } from '../../shared/i18n';
import { fetchImage } from './api';

/**
 * Imagem guardada: buscada pela rota própria com o nome da conta e exibida por URL de objeto,
 * revogada ao sair. Nunca há `src` com o caminho da rota (o navegador não levaria o nome da conta).
 */
export function StoredImage({
  messageId,
  size,
  onFailure,
}: {
  messageId: string;
  size?: { width?: number; height?: number };
  onFailure: (failure: unknown) => void;
}) {
  const { t } = useI18n();
  const account = useAccountName();
  const [url, setUrl] = useState<string>();
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    let current = true;
    let created: string | undefined;
    fetchImage(account, messageId).then(
      (blob) => {
        if (!current) return;
        created = URL.createObjectURL(blob);
        setUrl(created);
      },
      (failure: unknown) => {
        if (!current) return;
        setMissing(true);
        if (!(failure instanceof RequestError && failure.status === 404)) onFailure(failure);
      },
    );
    return () => {
      current = false;
      if (created) URL.revokeObjectURL(created);
    };
  }, [account, messageId, onFailure]);

  if (missing) return <p className="text-sm text-muted-foreground">{t('inbox.image.unavailable')}</p>;
  if (!url) return null;
  return (
    <img
      src={url}
      alt={t('inbox.image.alt')}
      width={size?.width}
      height={size?.height}
      className="h-auto max-h-80 max-w-full rounded-md"
    />
  );
}
