/** Conexão de cada conta e o vínculo vigente dela (data-model da 004). */

export type LinkState = 'creating' | 'linked' | 'ending';

export interface Link {
  /** Nome da instância na integração. */
  name: string;
  state: LinkState;
}

/**
 * Toda transição é condicionada ao nome esperado: pedido antigo não altera vínculo posterior. Todas
 * as operações têm o prazo do armazenamento e falham com `StorageUnavailableError`.
 */
export interface ConnectionStore {
  /** Vínculo gravado na conexão da conta, vigente ou não. */
  findLink(accountId: string): Promise<Link | undefined>;
  /**
   * Cria a conexão se faltar e grava `creating`; só se o acesso ainda vale. Grava `collect_from = now`
   * e, vindo `accept` igual à versão vigente, o aceite, na mesma transação do vínculo.
   */
  beginLink(
    accountId: string,
    name: string,
    access: Buffer,
    now: Date,
    accept?: number,
  ): Promise<boolean>;
  /**
   * `ending` no vínculo `name` da conta; só se o acesso (de quem pede) ainda vale. `false` também se
   * a conta não tem esse vínculo.
   */
  beginEnding(accountId: string, name: string, access: Buffer, now: Date): Promise<boolean>;
  /** `creating` → `linked`, pelo nome. */
  confirmLink(name: string): Promise<void>;
  /** Remove o vínculo, pelo nome; conexão e avisos ficam. */
  clearLink(name: string): Promise<void>;
  /** Para a conferência de resíduo: existe alguma conexão e quais vínculos estão gravados. */
  links(): Promise<{ anyConnection: boolean; links: Link[] }>;
  /** Cria a conexão sem dono com `operator` somente se não existe conexão alguma. */
  adoptPreserved(): Promise<void>;
}
