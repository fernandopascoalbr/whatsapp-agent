// Entrada dos comandos do administrador (contracts/cli.md, "Entrada"). Com terminal, o modo bruto
// cuida do eco: a senha nunca aparece. Sem terminal, cada pedido consome uma linha.
import { StringDecoder } from 'node:string_decoder';

/** Ctrl+C, Ctrl+D ou fim da entrada. */
export class Interrupted extends Error {
  constructor() {
    super('entrada interrompida');
    this.name = 'Interrupted';
  }
}

export type Input = NodeJS.ReadableStream & {
  isTTY?: boolean;
  setRawMode?: (raw: boolean) => unknown;
};

export interface Terminal {
  /** Com `secret`, o que se digita não é ecoado. Rejeita com `Interrupted`. */
  ask(prompt: string, options?: { secret?: boolean }): Promise<string>;
  print(line: string): void;
  /** Solta a entrada, para o processo poder encerrar. */
  close(): void;
}

const ESCAPE = '\x1b';

export function createTerminal(input: Input, output: NodeJS.WritableStream): Terminal {
  const tty = input.isTTY === true;
  const decoder = new StringDecoder('utf8');
  /** Caracteres recebidos e ainda não consumidos por um pedido. */
  const queue: string[] = [];
  let ended = false;
  let skipLineFeed = false;
  let wake = () => {};

  const receive = (chunk: Buffer | string) => {
    queue.push(...(typeof chunk === 'string' ? chunk : decoder.write(chunk)));
    wake();
  };
  const finish = () => {
    ended = true;
    wake();
  };
  input.on('data', receive);
  input.on('end', finish);
  input.on('error', finish);
  input.pause();

  async function next(): Promise<string | undefined> {
    while (queue.length === 0 && !ended) {
      await new Promise<void>((resolve) => {
        wake = resolve;
        input.resume();
      });
    }
    return queue.shift();
  }

  async function line(): Promise<string> {
    let text = '';
    for (;;) {
      const character = await next();
      if (character === '\n') return text.replace(/\r$/, '');
      if (character === undefined) {
        if (text === '') throw new Interrupted();
        return text;
      }
      text += character;
    }
  }

  /** Descarta o restante de uma sequência de escape (setas, teclas de função). */
  async function skipEscape(): Promise<void> {
    const kind = await next();
    if (kind === undefined) return;
    // Escape sozinho: um controle em seguida continua valendo.
    if (kind < ' ') return void queue.unshift(kind);
    if (kind === 'O') return void (await next());
    if (kind !== '[') return;
    let character = await next();
    while (character !== undefined && !(character >= '@' && character <= '~')) {
      character = await next();
    }
  }

  async function typed(echo: boolean): Promise<string> {
    const text: string[] = [];
    for (;;) {
      const character = await next();
      const afterReturn = skipLineFeed;
      skipLineFeed = character === '\r';
      if (character === '\n' && afterReturn) continue;
      if (character === '\r' || character === '\n') return text.join('');
      if (character === undefined || character === '\x03' || character === '\x04') {
        throw new Interrupted();
      }
      if (character === ESCAPE) {
        await skipEscape();
      } else if (character === '\x7f' || character === '\b') {
        if (text.pop() !== undefined && echo) output.write('\b \b');
      } else if (character >= ' ') {
        text.push(character);
        if (echo) output.write(character);
      }
    }
  }

  return {
    async ask(prompt, { secret = false } = {}) {
      if (!tty) {
        output.write(`${prompt}\n`);
        try {
          return await line();
        } finally {
          input.pause();
        }
      }
      // Antes do pedido: nada digitado depois dele pode ser ecoado pelo próprio terminal.
      input.setRawMode?.(true);
      try {
        output.write(prompt);
        return await typed(!secret);
      } finally {
        input.pause();
        input.setRawMode?.(false);
        output.write('\n');
      }
    },
    print(text) {
      output.write(`${text}\n`);
    },
    close() {
      input.pause();
    },
  };
}
