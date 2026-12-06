// Acesso por conta: entrar, consultar, sair e trocar a própria senha. Nada é guardado em memória: cada pedido consulta o
// armazenamento (plan, "Estado de autenticação no armazenamento").
import { Inject, Injectable } from '@nestjs/common';
import { type Config, CONFIG } from '../../shared/config.js';
import { ApiException } from '../../shared/safe-exception.filter.js';
import { STORAGE, type Storage, type StoredAccount } from '../../storage/index.js';
import { conclude, reserve } from './attempts.js';
import { hashPassword, verifyPassword } from './passwords.js';
import { isLoginInput, passwordProblem } from './rules.js';
import { stored } from './stored.js';
import { attemptKey, newToken, tokenHash } from './tokens.js';

/** Validade fixa de um acesso, sem renovação. */
export const ACCESS_SECONDS = 8 * 60 * 60;

/** Um acesso válido e a conta dele. */
export interface Access {
  account: StoredAccount;
  token: Buffer;
}

/** O que as respostas informam sobre a própria conta. */
export const identity = ({ name, role, mustChangePassword }: StoredAccount) => ({
  name,
  role,
  passwordChangeRequired: mustChangePassword,
});

const refused = () => new ApiException(401, 'INVALID_CREDENTIALS');

@Injectable()
export class AccessService {
  constructor(
    @Inject(STORAGE) private readonly storage: Storage,
    @Inject(CONFIG) private readonly config: Config,
  ) {}

  /** Nome inexistente, senha errada e conta desativada recebem a mesma recusa (FR-008). */
  login(name: unknown, password: unknown) {
    if (!isLoginInput(name, password)) throw new ApiException(400, 'BAD_REQUEST');
    return stored(async () => {
      const { account } = await this.checkPassword(name as string, password as string);
      if (!account) throw refused();
      const token = newToken();
      const now = new Date();
      const expiresAt = new Date(now.getTime() + ACCESS_SECONDS * 1000);
      // Desativação ou redefinição durante a conferência prevalece: o acesso não é aberto.
      const opened = await this.storage.accounts.openAccess(
        account.id,
        account.passwordHash,
        tokenHash(token),
        now,
        expiresAt,
      );
      if (!opened) throw refused();
      return { token, account };
    });
  }

  /** `undefined`: o token não corresponde a um acesso válido. */
  find(token: string): Promise<Access | undefined> {
    const hash = tokenHash(token);
    return stored(async () => {
      const account = await this.storage.accounts.findAccess(hash, new Date());
      return account && { account, token: hash };
    });
  }

  end(access: Access): Promise<void> {
    return stored(() => this.storage.accounts.endAccess(access.token));
  }

  /**
   * Troca a própria senha. As regras da nova são conferidas antes, sem contar tentativa; a senha
   * atual errada conta no mesmo limite do login (US5).
   */
  changePassword(access: Access, current: unknown, next: unknown): Promise<void> {
    const { name } = access.account;
    if (!isLoginInput(name, current)) throw new ApiException(400, 'BAD_REQUEST');
    const problem = passwordProblem(next, name);
    if (problem) throw new ApiException(400, problem);
    const currentPassword = current as string;
    const newPassword = next as string;
    if (newPassword.normalize('NFC') === currentPassword.normalize('NFC')) {
      throw new ApiException(400, 'PASSWORD_UNCHANGED');
    }
    return stored(async () => {
      const { account, limitReached } = await this.checkPassword(name, currentPassword);
      // Quem erra até o limite perde o acesso em uso; os demais continuam.
      if (limitReached) {
        await this.storage.accounts.endAccess(access.token);
        throw new ApiException(401, 'ACCESS_ENDED');
      }
      if (!account) throw new ApiException(400, 'CURRENT_PASSWORD_INCORRECT');
      const changed = await this.storage.accounts.changePassword(
        account.id,
        account.passwordHash,
        await hashPassword(newPassword),
        access.token,
        new Date(),
      );
      // Saída, expiração, desativação ou redefinição durante a conferência prevalece.
      if (!changed) throw new ApiException(401, 'UNAUTHORIZED');
    });
  }

  /**
   * Confere uma senha sob o limite de tentativas do nome. `account` só vem quando a senha confere em
   * uma conta ativa; sem conseguir concluir, nada se informa sobre a senha.
   */
  private async checkPassword(name: string, password: string) {
    const { accounts } = this.storage;
    const key = attemptKey(name, this.config.appDbPassword);
    const reservedAt = new Date();
    const reservation = await accounts.updateAttempts(key, (state) => reserve(state, reservedAt));
    if (reservation === 'blocked') throw new ApiException(429, 'TRY_LATER');
    const found = await accounts.findByName(name);
    const usable = found?.active ? found : undefined;
    const matches = await verifyPassword(password, usable?.passwordHash);
    const { limitReached } = await accounts.updateAttempts(key, (state) =>
      conclude(state, reservedAt, matches, new Date()),
    );
    return { account: matches ? usable : undefined, limitReached };
  }
}
