// Gestão de contas pelo administrador (US4, FR-017): criar, listar, desativar, reativar e definir
// nova senha provisória. Quem pode chamar é decidido pela guarda, antes de qualquer busca.
import { Inject, Injectable } from '@nestjs/common';
import { type Config, CONFIG } from '../../shared/config.js';
import { ApiException } from '../../shared/safe-exception.filter.js';
import { ConnectionsService, type Requester } from '../connections/index.js';
import { STORAGE, type Storage } from '../../storage/index.js';
import { hashPassword } from './passwords.js';
import { isValidName, passwordProblem } from './rules.js';
import { stored } from './stored.js';
import { attemptKey } from './tokens.js';

const invalid = (code = 'BAD_REQUEST') => new ApiException(400, code);

function newPassword(password: unknown, name: string): string {
  const problem = passwordProblem(password, name);
  if (problem) throw invalid(problem);
  return password as string;
}

@Injectable()
export class ManagementService {
  constructor(
    @Inject(STORAGE) private readonly storage: Storage,
    @Inject(CONFIG) private readonly config: Config,
    @Inject(ConnectionsService) private readonly connections: ConnectionsService,
  ) {}

  /** Somente estes campos saem em resposta. */
  list() {
    return stored(async () =>
      (await this.storage.accounts.list()).map(({ name, role, active, createdAt }) => ({
        name,
        role,
        status: active ? 'active' : 'disabled',
        createdAt: createdAt.toISOString(),
      })),
    );
  }

  /** Toda conta criada aqui é comum e nasce com senha provisória. */
  create(name: unknown, password: unknown): Promise<void> {
    if (!isValidName(name)) throw invalid('NAME_INVALID');
    const provisional = newPassword(password, name);
    return stored(async () => {
      const created = await this.storage.accounts.create({
        name,
        passwordHash: await hashPassword(provisional),
        role: 'common',
        mustChangePassword: true,
        createdAt: new Date(),
      });
      if (created !== 'created') throw new ApiException(409, 'NAME_IN_USE');
    });
  }

  /** Repetir o estado atual é aceito. */
  setStatus(name: unknown, status: unknown): Promise<void> {
    if (typeof name !== 'string' || (status !== 'active' && status !== 'disabled')) throw invalid();
    return stored(async () => {
      const account = await this.managed(name);
      await this.storage.accounts.setActive(account.id, status === 'active');
    });
  }

  /**
   * Encerra o vínculo de WhatsApp, os acessos e o bloqueio; o estado da conta não muda. A conexão
   * fica trancada até a senha ser gravada.
   */
  resetPassword(requester: Requester, name: unknown, password: unknown): Promise<void> {
    if (typeof name !== 'string') throw invalid();
    return stored(async () => {
      const account = await this.managed(name);
      const provisional = newPassword(password, account.name);
      await this.connections.replacePassword(
        account.id,
        await hashPassword(provisional),
        attemptKey(account.name, this.config.appDbPassword),
        requester,
      );
    });
  }

  /** A conta sobre a qual a gestão pode agir: existente e comum. */
  private async managed(name: string) {
    // Um nome fora das regras não pertence a conta alguma e nem chega ao banco.
    const account = isValidName(name) ? await this.storage.accounts.findByName(name) : undefined;
    if (!account) throw new ApiException(404, 'NOT_FOUND');
    if (account.role === 'administrator') throw new ApiException(403, 'ADMINISTRATOR_PROTECTED');
    return account;
  }
}
