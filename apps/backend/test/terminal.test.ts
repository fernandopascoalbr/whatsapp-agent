import { describe, expect, it } from 'vitest';
import { Interrupted } from '../src/features/accounts/terminal.js';
import { fakeTerminal } from './fake-terminal.js';

const PASSWORD = 'SENTINELA-senha-digitada';
const modes = (events: string[]) => events.filter((event) => event.startsWith('raw'));

describe('terminal interativo (contracts/cli.md, "Entrada")', () => {
  it('ativa o modo bruto antes de escrever o pedido e o restaura no fim', async () => {
    const fake = fakeTerminal();
    const answer = fake.terminal.ask('Nome: ');
    expect(fake.events).toEqual(['raw true', 'write Nome: ']);
    fake.type('ana\r');
    expect(await answer).toBe('ana');
    expect(modes(fake.events).at(-1)).toBe('raw false');
  });

  it('o nome tem eco; a senha não', async () => {
    const fake = fakeTerminal();
    const name = fake.terminal.ask('Nome: ');
    fake.type('ana\r');
    await name;
    const password = fake.terminal.ask('Senha: ', { secret: true });
    fake.type(`${PASSWORD}\r`);
    expect(await password).toBe(PASSWORD);
    expect(fake.written()).toBe('Nome: ana\nSenha: \n');
  });

  it('Backspace apaga um caractere inteiro; no vazio não apaga o pedido', async () => {
    const fake = fakeTerminal();
    const answer = fake.terminal.ask('Nome: ');
    fake.type('\x7fabç😀\x7f\bd\n');
    expect(await answer).toBe('abd');
    expect(fake.written()).toBe('Nome: abç😀\b \b\b \bd\n');
  });

  it('sequências de escape e outros controles são ignorados, mesmo divididos', async () => {
    const fake = fakeTerminal();
    const answer = fake.terminal.ask('Senha: ', { secret: true });
    fake.type('a\x1b[A\x1b[1;5Cb\x1bOP\t\x00c\x1b[');
    fake.type('3~d\x1b\r');
    expect(await answer).toBe('abcd');
  });

  it('um caractere dividido entre dois pedaços chega inteiro', async () => {
    const fake = fakeTerminal();
    const answer = fake.terminal.ask('Senha: ', { secret: true });
    const bytes = Buffer.from('é\r');
    fake.type(bytes.subarray(0, 1));
    fake.type(bytes.subarray(1));
    expect(await answer).toBe('é');
  });

  it('o que foi colado de uma vez atende os pedidos seguintes; CR LF conta como um fim', async () => {
    const fake = fakeTerminal();
    const first = fake.terminal.ask('1: ');
    fake.type('um\r\ndois\r');
    expect(await first).toBe('um');
    expect(await fake.terminal.ask('2: ')).toBe('dois');
  });

  for (const [title, act] of [
    ['Ctrl+C', (fake: ReturnType<typeof fakeTerminal>) => fake.type('abc\x03')],
    ['Ctrl+D', (fake: ReturnType<typeof fakeTerminal>) => fake.type('\x04')],
    ['fim da entrada', (fake: ReturnType<typeof fakeTerminal>) => fake.end()],
  ] as const) {
    it(`${title} interrompe e restaura o modo`, async () => {
      const fake = fakeTerminal();
      const answer = fake.terminal.ask('Senha: ', { secret: true });
      act(fake);
      await expect(answer).rejects.toBeInstanceOf(Interrupted);
      expect(modes(fake.events).at(-1)).toBe('raw false');
      expect(fake.written()).not.toContain('abc');
      fake.terminal.close();
    });
  }

  it('print escreve uma linha; close pausa a entrada e é repetível', () => {
    const fake = fakeTerminal();
    fake.terminal.print('pronto');
    fake.terminal.close();
    fake.terminal.close();
    expect(fake.written()).toBe('pronto\n');
    expect(fake.input.isPaused()).toBe(true);
  });
});

describe('entrada sem terminal', () => {
  it('uma linha por pedido, na mesma ordem, sem modo bruto nem eco', async () => {
    const fake = fakeTerminal({ tty: false });
    fake.type(`ana\r\n${PASSWORD}\n com espaços \n`);
    fake.end();
    expect(await fake.terminal.ask('Nome: ')).toBe('ana');
    expect(await fake.terminal.ask('Senha: ', { secret: true })).toBe(PASSWORD);
    expect(await fake.terminal.ask('Confirme: ', { secret: true })).toBe(' com espaços ');
    expect(fake.written()).toBe('Nome: \nSenha: \nConfirme: \n');
    expect(modes(fake.events)).toEqual([]);
  });

  it('a última linha vale mesmo sem fim de linha; depois dela, interrompe', async () => {
    const fake = fakeTerminal({ tty: false });
    const first = fake.terminal.ask('1: ');
    fake.type('um');
    fake.end();
    expect(await first).toBe('um');
    await expect(fake.terminal.ask('2: ')).rejects.toBeInstanceOf(Interrupted);
  });

  it('caracteres de controle fazem parte da linha', async () => {
    const fake = fakeTerminal({ tty: false });
    fake.type('a\tb\x03\n');
    expect(await fake.terminal.ask('1: ')).toBe('a\tb\x03');
  });
});
