import { authorized } from '../../shared/api';

export interface Notices {
  total: number;
  lastReceivedAt: string | null;
  types: Record<string, { count: number; lastReceivedAt: string }>;
}

export const fetchNotices = async () => (await authorized('/api/whatsapp/notices')) as Notices;
