import { Controller, Get, Inject } from '@nestjs/common';
import { EvolutionClient } from '../../integrations/evolution/index.js';
import { ApiException } from '../../shared/safe-exception.filter.js';
import { STORAGE, type Storage } from '../../storage/index.js';
import { Public } from '../accounts/index.js';

@Controller()
export class HealthController {
  constructor(
    @Inject(EvolutionClient) private readonly evolution: EvolutionClient,
    @Inject(STORAGE) private readonly storage: Storage,
  ) {}

  /**
   * Verificação de saúde do contêiner: o armazenamento já foi preparado desde o início do processo.
   * Uma indisponibilidade posterior não muda a resposta (FR-026).
   */
  @Public()
  @Get('health/ready')
  ready() {
    if (!this.storage.isPrepared()) throw new ApiException(503, 'STORAGE_NOT_PREPARED');
    return { status: 'ok' };
  }

  /** Público: informa disponibilidade e nada mais. As consultas são feitas na hora, em paralelo. */
  @Public()
  @Get('api/health')
  async health() {
    const [whatsappIntegration, available] = await Promise.all([
      this.evolution.checkAvailability(),
      this.storage.isAvailable(),
    ]);
    return {
      backend: 'available',
      whatsappIntegration,
      storage: available ? 'available' : 'unavailable',
    };
  }
}
