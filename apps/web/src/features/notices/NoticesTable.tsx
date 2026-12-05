import { type MessageKey, useI18n } from '../../shared/i18n';
import type { Notices } from './api';

const TYPES: Record<string, MessageKey> = {
  'messages.upsert': 'notices.type.messages',
  'connection.update': 'notices.type.connection',
  other: 'notices.type.other',
};

const typeKey = (type: string): MessageKey =>
  (Object.hasOwn(TYPES, type) && TYPES[type]) || 'state.unknown';

export function NoticesTable({ notices }: { notices: Notices }) {
  const { t, formatDate, formatNumber } = useI18n();
  const entries = Object.entries(notices.types);
  if (entries.length === 0) return <p>{t('notices.empty')}</p>;
  return (
    <table>
      <thead>
        <tr>
          <th>{t('notices.column.type')}</th>
          <th>{t('notices.column.lastReceived')}</th>
          <th>{t('notices.column.count')}</th>
        </tr>
      </thead>
      <tbody>
        {entries.map(([type, entry]) => (
          <tr key={type}>
            <td>{t(typeKey(type))}</td>
            <td>{formatDate(entry.lastReceivedAt)}</td>
            <td>{formatNumber(entry.count)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
