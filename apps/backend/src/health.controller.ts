import { Controller, Get } from '@nestjs/common';

@Controller()
export class HealthController {
  /** Saúde do próprio backend, usada só pelo healthcheck: não consulta a Evolution. */
  @Get('health/live')
  live() {
    return { status: 'ok' };
  }
}
