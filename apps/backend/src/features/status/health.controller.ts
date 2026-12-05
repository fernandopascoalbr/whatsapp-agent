import { Controller, Get, Inject } from '@nestjs/common';
import { EvolutionClient } from '../../integrations/evolution/index.js';

@Controller()
export class HealthController {
  constructor(@Inject(EvolutionClient) private readonly evolution: EvolutionClient) {}

  /** Saúde do próprio backend, usada só pelo healthcheck: não consulta a Evolution. */
  @Get('health/live')
  live() {
    return { status: 'ok' };
  }

  /** Público: informa disponibilidade e nada mais. A consulta é feita na hora, sem estado guardado. */
  @Get('api/health')
  async health() {
    return { backend: 'available', whatsappIntegration: await this.evolution.checkAvailability() };
  }
}
