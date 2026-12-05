import { send } from '../../shared/api';

export type Integration = 'available' | 'unauthenticated' | 'unavailable';

export type Storage = 'available' | 'unavailable';

const ADMINISTRATOR = ['present', 'missing', 'unknown'] as const;

export type Administrator = (typeof ADMINISTRATOR)[number];

export interface Health {
  backend: 'available' | 'unavailable';
  whatsappIntegration: Integration | 'unknown';
  storage: Storage | 'unknown';
  administrator: Administrator;
}

const INTEGRATION: readonly string[] = ['available', 'unauthenticated', 'unavailable'];
const STORAGE: readonly Storage[] = ['available', 'unavailable'];
const UNREACHABLE: Health = {
  backend: 'unavailable',
  whatsappIntegration: 'unknown',
  storage: 'unknown',
  administrator: 'unknown',
};

/** Nunca rejeita nem fica pendente: falha, demora ou resposta inválida viram "indisponível". */
export async function fetchHealth(): Promise<Health> {
  try {
    const response = await send('/api/health');
    if (response.status !== 200) return UNREACHABLE;
    const body = response.body as Partial<Health> | null;
    if (body?.backend !== 'available' || !INTEGRATION.includes(body.whatsappIntegration ?? '')) {
      return UNREACHABLE;
    }
    return {
      backend: 'available',
      whatsappIntegration: body.whatsappIntegration as Integration,
      // Um valor ausente ou desconhecido não afeta a leitura das outras ligações.
      storage: STORAGE.find((value) => value === body.storage) ?? 'unknown',
      administrator: ADMINISTRATOR.find((value) => value === body.administrator) ?? 'unknown',
    };
  } catch {
    return UNREACHABLE;
  }
}
