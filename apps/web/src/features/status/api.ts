import { send } from '../../shared/api';

export type Integration = 'available' | 'unauthenticated' | 'unavailable';

export interface Health {
  backend: 'available' | 'unavailable';
  whatsappIntegration: Integration | 'unknown';
}

const INTEGRATION: readonly string[] = ['available', 'unauthenticated', 'unavailable'];
const UNREACHABLE: Health = { backend: 'unavailable', whatsappIntegration: 'unknown' };

/** Nunca rejeita nem fica pendente: falha, demora ou resposta inválida viram "indisponível". */
export async function fetchHealth(): Promise<Health> {
  try {
    const response = await send('/api/health');
    if (response.status !== 200) return UNREACHABLE;
    const body = response.body as Partial<Health> | null;
    if (body?.backend !== 'available' || !INTEGRATION.includes(body.whatsappIntegration ?? '')) {
      return UNREACHABLE;
    }
    return { backend: 'available', whatsappIntegration: body.whatsappIntegration as Integration };
  } catch {
    return UNREACHABLE;
  }
}
