// Criação e recuperação do administrador, pela máquina do ambiente (contracts/cli.md). A saída tem
// somente mensagens constantes e, na recuperação, o nome do administrador.
import { type Storage, StorageUnavailableError } from '../../storage/index.js';
import { hashPassword } from './passwords.js';
import { isValidName, type PasswordProblem, passwordProblem } from './rules.js';
import { Interrupted, type Terminal } from './terminal.js';
import { attemptKey } from './tokens.js';

export type AdminAction = 'create' | 'recover';

export interface AdminContext {
  storage: Pick<Storage, 'openPrepared' | 'accounts'>;
  terminal: Terminal;
  /** Segredo de onde sai a chave do controle de tentativas, o mesmo da aplicação. */
  secret: string;
}

const DONE = 0;
const REFUSED = 1;
const INTERRUPTED = 130;

const UNAVAILABLE = 'armazenamento não preparado ou indisponível';
const EXISTS =
  'já existe um administrador; nada foi alterado. Para redefinir a senha: pnpm admin:recover';
const NAME_RULE =
  'nome inválido: use de 3 a 32 caracteres entre letras sem acento, dígitos, ponto, hífen e sublinhado';
const PASSWORD_RULES: Record<PasswordProblem, string> = {
  PASSWORD_LENGTH: 'senha inválida: use de 12 a 128 caracteres',
  PASSWORD_EQUALS_NAME: 'senha inválida: não pode ser igual ao nome de acesso',
};

/** Recusa com mensagem constante; nada foi alterado. */
class Refusal extends Error {}

async function askPassword(terminal: Terminal) {
  return {
    password: await terminal.ask('Senha: ', { secret: true }),
    confirmation: await terminal.ask('Confirme a senha: ', { secret: true }),
  };
}

function checkPassword(name: string, entry: { password: string; confirmation: string }): string {
  const problem = passwordProblem(entry.password, name);
  if (problem) throw new Refusal(PASSWORD_RULES[problem]);
  if (entry.password.normalize('NFC') !== entry.confirmation.normalize('NFC')) {
    throw new Refusal('a confirmação não confere; nada foi alterado');
  }
  return entry.password;
}

async function create({ storage, terminal }: AdminContext): Promise<void> {
  if (await storage.accounts.hasAdministrator()) throw new Refusal(EXISTS);
  const name = await terminal.ask('Nome de acesso: ');
  const entry = await askPassword(terminal);
  if (!isValidName(name)) throw new Refusal(NAME_RULE);
  const password = checkPassword(name, entry);
  const created = await storage.accounts.create({
    name,
    passwordHash: await hashPassword(password),
    role: 'administrator',
    mustChangePassword: false,
    createdAt: new Date(),
  });
  // Outra criação pode ter vencido enquanto os dados eram digitados.
  if (created === 'administrator-exists') throw new Refusal(EXISTS);
  if (created === 'name-in-use') throw new Refusal('nome de acesso já em uso; nada foi alterado');
  terminal.print('administrador criado');
}

async function recover({ storage, terminal, secret }: AdminContext): Promise<void> {
  const administrator = await storage.accounts.findAdministrator();
  if (!administrator) throw new Refusal('não há administrador; execute pnpm admin:create');
  const { id, name } = administrator;
  terminal.print(`administrador: ${name}`);
  const password = checkPassword(name, await askPassword(terminal));
  await storage.accounts.replacePassword(
    id,
    await hashPassword(password),
    false,
    attemptKey(name, secret),
  );
  terminal.print('senha redefinida; acessos anteriores encerrados e bloqueio removido');
}

const ACTIONS = { create, recover };

/** Devolve o código de saída. Nenhuma exceção é impressa nem repassada. */
export async function runAdminCommand(action: AdminAction, context: AdminContext): Promise<number> {
  const { storage, terminal } = context;
  try {
    if (!(await storage.openPrepared())) throw new Refusal(UNAVAILABLE);
    await ACTIONS[action](context);
    return DONE;
  } catch (error) {
    if (error instanceof Interrupted) {
      terminal.print('interrompido; nada foi alterado');
      return INTERRUPTED;
    }
    if (error instanceof Refusal) terminal.print(error.message);
    else if (error instanceof StorageUnavailableError) terminal.print(UNAVAILABLE);
    else terminal.print('falha inesperada; não foi possível confirmar a operação');
    return REFUSED;
  }
}
