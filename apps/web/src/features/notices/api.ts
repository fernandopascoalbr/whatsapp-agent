import { authorized } from '../../shared/api';

export interface Notices {
  total: number;
  lastReceivedAt: string | null;
  types: Record<string, { count: number; lastReceivedAt: string }>;
}

export const fetchNotices = async (account: string) =>
  (await authorized('/api/whatsapp/notices', { account })) as Notices;
