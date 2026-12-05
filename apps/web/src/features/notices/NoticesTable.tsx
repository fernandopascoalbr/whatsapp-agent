import { type MessageKey, useI18n } from '../../shared/i18n';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../shared/ui';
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
  if (entries.length === 0) {
    return <p className="text-sm text-muted-foreground">{t('notices.empty')}</p>;
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{t('notices.column.type')}</TableHead>
          <TableHead>{t('notices.column.lastReceived')}</TableHead>
          <TableHead>{t('notices.column.count')}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {entries.map(([type, entry]) => (
          <TableRow key={type}>
            <TableCell>{t(typeKey(type))}</TableCell>
            <TableCell>{formatDate(entry.lastReceivedAt)}</TableCell>
            <TableCell>{formatNumber(entry.count)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
