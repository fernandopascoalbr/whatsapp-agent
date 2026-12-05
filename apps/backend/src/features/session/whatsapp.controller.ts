import { Controller, Delete, Get, HttpCode, Inject, Post, UseGuards } from '@nestjs/common';
import {
  EvolutionClient,
  type InstanceState,
  IntegrationError,
} from '../../integrations/evolution/index.js';
import { ApiException } from '../../shared/safe-exception.filter.js';
import { OperatorGuard } from '../operator/index.js';

const STATES = {
  open: 'connected',
  connecting: 'connecting',
  closed: 'disconnected',
  missing: 'disconnected',
} as const satisfies Record<InstanceState, string>;

async function reachable<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof IntegrationError) throw new ApiException(503, 'INTEGRATION_UNAVAILABLE');
    throw error;
  }
}

/** Sessão do único número. O estado não é guardado: cada consulta é feita na hora. */
@Controller('api/whatsapp/session')
@UseGuards(OperatorGuard)
export class WhatsappController {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(@Inject(EvolutionClient) private readonly evolution: EvolutionClient) {}

  @Get()
  async state() {
    try {
      return { state: STATES[await this.evolution.instanceState()] };
    } catch (error) {
      if (error instanceof IntegrationError) return { state: 'integration_unavailable' };
      throw error;
    }
  }

  @Post('pairing')
  @HttpCode(200)
  pair() {
    return this.serialized(async () => {
      const current = await this.evolution.instanceState();
      // Uma sessão conectada nunca é substituída sem que o operador a desconecte antes.
      if (current === 'open') throw new ApiException(409, 'SESSION_ALREADY_CONNECTED');
      // Sem QR a resposta leva `null`. A instância nunca é apagada daqui: a falha pode ser
      // passageira, e quem recomeça é o operador, desconectando.
      const qrCode =
        current === 'missing'
          ? await this.evolution.createInstance()
          : await this.evolution.connectInstance();
      return { state: 'connecting', qrCode };
    });
  }

  @Delete()
  @HttpCode(204)
  disconnect(): Promise<void> {
    return this.serialized(async () => {
      await this.evolution.logoutInstance();
      await this.evolution.deleteInstance();
    });
  }

  /** Uma operação que altera a sessão por vez. */
  private serialized<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.queue.then(() => reachable(operation));
    this.queue = result.catch(() => {});
    return result;
  }
}
