import { StorageUnavailableError } from '../../storage/index.js';
import { ApiException } from '../../shared/safe-exception.filter.js';

/** Sem armazenamento, a resposta é a não confirmação, com código estável (contracts/http-api.md). */
export async function stored<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof StorageUnavailableError) {
      throw new ApiException(503, 'STORAGE_UNAVAILABLE');
    }
    throw error;
  }
}
