import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runAdminCommand } from '../src/features/accounts/admin-command.js';
import { attemptKey, verifyPassword } from '../src/features/accounts/index.js';
import { ADMIN, COMMON, PASSWORD, seedAccount } from './accounts.js';
import { captureOutput, type Capture } from './capture-output.js';
import { FakeStorage } from './fake-storage.js';
import { fakeTerminal } from './fake-terminal.js';

const SECRET = 'SENTINELA-segredo-do-banco';
const NEW = 'SENTINELA-senha-nova-digitada';

const USAGE_NOT_PREPARED = 'armazenamento não preparado ou indisponível';

describe('comandos do administrador (contracts/cli.md)', () => {
  let storage: FakeStorage;
  let capture: Capture;

  beforeEach(() => {
    storage = new FakeStorage();
    capture = captureOutput();
  });

  afterEach(() => {
    const direct = capture.text();
    capture.restore();
    // Toda saída passa pelo terminal recebido.
    expect(direct).toBe('');
  });

  /** Executa o comando respondendo cada pedido, com terminal. */
  async function run(action: 'create' | 'recover', answers: string[]) {
    const fake = fakeTerminal();
    fake.type(answers.join(''));
    const code = await runAdminCommand(action, { storage, terminal: fake.terminal, secret: SECRET });
    const output = fake.written();
    expect(output).not.toMatch(/SENTINELA-|scrypt/);
    return { code, output };
  }

  const line = (text: string) => `${text}\r`;
  const lines = (...texts: string[]) => texts.map(line);
  const writes = () =>
    storage.accounts.calls.filter((call) => ['create', 'replacePassword'].includes(call));

  describe('create', () => {
    it('cria o administrador ativo, com senha definitiva (US1.2)', async () => {
      const { code, output } = await run('create', lines(ADMIN, NEW, NEW));
      expect(code).toBe(0);
      expect(output).toContain('administrador criado');
      expect(output).toContain(`Nome de acesso: ${ADMIN}`);
      const [account] = storage.accounts.accounts;
      expect(account).toMatchObject({
        name: ADMIN,
        role: 'administrator',
        active: true,
        mustChangePassword: false,
      });
      expect(await verifyPassword(NEW, account?.passwordHash)).toBe(true);
    });

    it('com administrador existente falha sem pedir nada e sem alterar (US1.3)', async () => {
      const before = structuredClone(await seedAccount(storage));
      const { code, output } = await run('create', []);
      expect(code).toBe(1);
      expect(output).toBe(
        'já existe um administrador; nada foi alterado. Para redefinir a senha: pnpm admin:recover\n',
      );
      expect(storage.accounts.accounts).toEqual([before]);
      expect(writes()).toEqual([]);
    });

    it('duas criações simultâneas: só uma vence', async () => {
      const [a, b] = await Promise.all([
        run('create', lines('primeiro', NEW, NEW)),
        run('create', lines('segundo', NEW, NEW)),
      ]);
      expect([a.code, b.code].sort()).toEqual([0, 1]);
      expect(`${a.output}${b.output}`).toContain('já existe um administrador');
      expect(storage.accounts.accounts).toHaveLength(1);
    });

    it('nome já usado por outra conta não cria', async () => {
      await seedAccount(storage, { role: 'common', name: 'ocupado' });
      const { code, output } = await run('create', lines('OCUPADO', NEW, NEW));
      expect(code).toBe(1);
      expect(output).toContain('nome de acesso já em uso; nada foi alterado');
      expect(storage.accounts.accounts).toHaveLength(1);
    });

    for (const [title, name, password, rule] of [
      ['nome curto', 'ab', NEW, 'nome inválido: use de 3 a 32 caracteres'],
      ['nome com espaço', 'a b c', NEW, 'nome inválido'],
      ['senha curta', ADMIN, 'curta', 'senha inválida: use de 12 a 128 caracteres'],
      ['senha longa', ADMIN, 'x'.repeat(129), 'senha inválida: use de 12 a 128 caracteres'],
      ['senha igual ao nome', 'administrador', 'ADMINISTRADOR', 'não pode ser igual ao nome'],
    ] as const) {
      it(`${title}: informa a regra e não cria (US1.4)`, async () => {
        const { code, output } = await run('create', lines(name, password, password));
        expect(code).toBe(1);
        expect(output).toContain(rule);
        expect(storage.accounts.accounts).toEqual([]);
        expect(writes()).toEqual([]);
      });
    }

    it('confirmação diferente não cria', async () => {
      const { code, output } = await run('create', lines(ADMIN, NEW, `${NEW}x`));
      expect(code).toBe(1);
      expect(output).toContain('a confirmação não confere; nada foi alterado');
      expect(writes()).toEqual([]);
    });

    for (const [title, answers] of [
      ['no nome', ['\x03']],
      ['na senha', [line(ADMIN), '\x04']],
      ['na confirmação', [line(ADMIN), line(NEW), 'SENT\x03']],
    ] as const) {
      it(`interrupção ${title}: código 130, sem efeito`, async () => {
        const { code, output } = await run('create', [...answers]);
        expect(code).toBe(130);
        expect(output).toContain('interrompido; nada foi alterado');
        expect(writes()).toEqual([]);
      });
    }
  });

  describe('recover', () => {
    const key = attemptKey(ADMIN, SECRET);

    /** Administrador bloqueado e com acesso aberto, e uma conta comum com os dois. */
    async function seeded() {
      const admin = await seedAccount(storage, { mustChangePassword: true });
      const common = await seedAccount(storage, { role: 'common' });
      const expiresAt = new Date(Date.now() + 60_000);
      const state = { failedAt: [], pendingAt: [], lockedUntil: expiresAt, expiresAt };
      for (const account of [admin, common]) {
        storage.accounts.accesses.set(account.name, { accountId: account.id, expiresAt });
        storage.accounts.attempts.set(
          attemptKey(account.name, SECRET).toString('hex'),
          structuredClone(state),
        );
      }
      return structuredClone({ admin, common });
    }

    it('mostra o nome, troca a senha, encerra os acessos e tira o bloqueio (US1.9)', async () => {
      const { admin, common } = await seeded();
      const { code, output } = await run('recover', lines(NEW, NEW));
      expect(code).toBe(0);
      expect(output.startsWith(`administrador: ${ADMIN}\n`)).toBe(true);
      expect(output).toContain('senha redefinida');
      const [changed, untouched] = storage.accounts.accounts;
      expect(changed).toEqual({
        ...admin,
        passwordHash: changed?.passwordHash,
        mustChangePassword: false,
      });
      expect(await verifyPassword(NEW, changed?.passwordHash)).toBe(true);
      expect(untouched).toEqual(common);
      expect([...storage.accounts.accesses.keys()]).toEqual([COMMON]);
      expect(storage.accounts.attempts.has(key.toString('hex'))).toBe(false);
      expect(storage.accounts.attempts.size).toBe(1);
      expect(writes()).toEqual(['replacePassword']);
    });

    it('sem administrador falha indicando a criação', async () => {
      const { code, output } = await run('recover', []);
      expect(code).toBe(1);
      expect(output).toBe('não há administrador; execute pnpm admin:create\n');
    });

    it('interrompido depois de mostrar o nome, nada muda (US1.10)', async () => {
      await seeded();
      const before = structuredClone(storage.accounts.accounts);
      const { code, output } = await run('recover', ['\x03']);
      expect(code).toBe(130);
      expect(output).toContain(`administrador: ${ADMIN}`);
      expect(output).toContain('interrompido; nada foi alterado');
      expect(storage.accounts.accounts).toEqual(before);
      expect(storage.accounts.accesses.size).toBe(2);
    });

    for (const [title, answers, rule] of [
      ['senha fora das regras', lines('curta', 'curta'), 'senha inválida'],
      ['confirmação diferente', lines(NEW, PASSWORD), 'a confirmação não confere'],
    ] as const) {
      it(`${title}: nada muda`, async () => {
        await seeded();
        const { code, output } = await run('recover', [...answers]);
        expect(code).toBe(1);
        expect(output).toContain(rule);
        expect(writes()).toEqual([]);
      });
    }
  });

  for (const action of ['create', 'recover'] as const) {
    it(`${action}: armazenamento não preparado ou indisponível, sem pedir nada`, async () => {
      storage.prepared = false;
      const { code, output } = await run(action, []);
      expect(code).toBe(1);
      expect(output).toBe(`${USAGE_NOT_PREPARED}\n`);
      expect(storage.accounts.calls).toEqual([]);
    });

    it(`${action}: armazenamento que cai no meio é informado sem detalhes`, async () => {
      if (action === 'recover') await seedAccount(storage);
      const fake = fakeTerminal();
      const pending = runAdminCommand(action, { storage, terminal: fake.terminal, secret: SECRET });
      await expect.poll(() => fake.written()).toContain(':');
      storage.available = false;
      fake.type(lines(...(action === 'create' ? [ADMIN] : []), NEW, NEW).join(''));
      expect(await pending).toBe(1);
      expect(fake.written()).toContain(USAGE_NOT_PREPARED);
    });

    it(`${action}: falha inesperada não imprime a exceção`, async () => {
      storage.failure = new Error('SENTINELA-detalhe-da-excecao');
      const { code, output } = await run(action, []);
      expect(code).toBe(1);
      expect(output).toBe('falha inesperada; não foi possível confirmar a operação\n');
    });
  }
});
