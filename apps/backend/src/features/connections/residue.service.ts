// Conferência de resíduo (plan da 004, "Avisos e resíduo"): instância da plataforma que nenhum
// vínculo vigente nomeia é removida. Nunca toma a trava de uma conta.
import { Inject, Injectable } from '@nestjs/common';
import { EvolutionClient, IntegrationError } from '../../integrations/evolution/index.js';
import { log } from '../../shared/log.js';
import { STORAGE, type Storage, StorageUnavailableError } from '../../storage/index.js';
import { ConnectionsService } from './connections.service.js';
import { isPlatformName, PRESERVED_LINK } from './link-names.js';

const INTERVAL_MS = 60_000;

@Injectable()
export class ResidueService {
  private timer: NodeJS.Timeout | undefined;
  private running = false;
  /** Nomes em remoção: uma remoção por nome de cada vez. */
  private readonly removing = new Set<string>();

  constructor(
    @Inject(STORAGE) private readonly storage: Storage,
    @Inject(EvolutionClient) private readonly evolution: EvolutionClient,
    @Inject(ConnectionsService) private readonly connections: ConnectionsService,
  ) {}

  /** Confere agora e repete a cada intervalo, até `stop`. */
  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.sweep(), INTERVAL_MS);
    void this.sweep();
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  /** Uma conferência; não se sobrepõe a outra. Falhas se repetem na volta seguinte. */
  async sweep(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      // Ordem que elimina a corrida com criação em curso: listar, copiar pendentes, ler vínculos.
      const names = await this.evolution.listInstances();
      const vigent = await this.vigent();
      for (const name of names) {
        if (isPlatformName(name) && !vigent(name)) await this.remove(name);
      }
    } catch (error) {
      if (!(error instanceof IntegrationError || error instanceof StorageUnavailableError)) {
        log('unexpectedError');
      }
    } finally {
      this.running = false;
    }
  }

  /** Pedido de remoção de quem recebeu aviso de um nome que não é vínculo vigente. */
  async requestRemoval(name: string): Promise<void> {
    if (!isPlatformName(name)) return;
    try {
      const vigent = await this.vigent();
      if (!vigent(name)) await this.remove(name);
    } catch (error) {
      if (!(error instanceof IntegrationError || error instanceof StorageUnavailableError)) {
        log('unexpectedError');
      }
    }
  }

  /** Copia o conjunto pendente e depois lê os vínculos; `operator` com a tabela vazia vale. */
  private async vigent(): Promise<(name: string) => boolean> {
    const pending = new Set(this.connections.pendingNames());
    const { anyConnection, links } = await this.storage.connections.links();
    // `creating` só vale enquanto a criação está em curso neste processo.
    const linked = new Set(
      links.filter(({ state }) => state !== 'creating').map(({ name }) => name),
    );
    return (name) =>
      pending.has(name) ||
      linked.has(name) ||
      (name === PRESERVED_LINK && !anyConnection);
  }

  private async remove(name: string): Promise<void> {
    if (this.removing.has(name)) return;
    this.removing.add(name);
    try {
      await this.evolution.logoutInstance(name).catch(() => {});
      await this.evolution.deleteInstance(name);
    } catch {
      // Repete na conferência seguinte.
    } finally {
      this.removing.delete(name);
    }
  }
}
