// Todas as chamadas usam caminhos relativos /api/: o navegador só fala com a origem da interface,
// que repassa ao backend.

export type Integration = 'available' | 'unauthenticated' | 'unavailable';

export interface Health {
  backend: 'available' | 'unavailable';
  whatsappIntegration: Integration | 'unknown';
}

const TIMEOUT_MS = 5000;
const INTEGRATION: readonly string[] = ['available', 'unauthenticated', 'unavailable'];
const UNREACHABLE: Health = { backend: 'unavailable', whatsappIntegration: 'unknown' };

/** Nunca rejeita nem fica pendente: falha, demora ou resposta inválida viram "indisponível". */
export async function fetchHealth(): Promise<Health> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch('/api/health', { signal: controller.signal });
    if (response.status !== 200) return UNREACHABLE;
    const body = (await response.json()) as Partial<Health> | null;
    if (body?.backend !== 'available' || !INTEGRATION.includes(body.whatsappIntegration ?? '')) {
      return UNREACHABLE;
    }
    return { backend: 'available', whatsappIntegration: body.whatsappIntegration as Integration };
  } catch {
    return UNREACHABLE;
  } finally {
    clearTimeout(timer);
  }
}
