/** Entrada e saída sintéticas do terminal, com o registro de modo bruto e escritas em ordem. */
import { PassThrough, Writable } from 'node:stream';
import { createTerminal } from '../src/features/accounts/terminal.js';

export function fakeTerminal({ tty = true } = {}) {
  const events: string[] = [];
  let written = '';
  const input = Object.assign(new PassThrough(), {
    isTTY: tty,
    setRawMode(raw: boolean) {
      events.push(`raw ${raw}`);
    },
  });
  const output = new Writable({
    write(chunk: Buffer, _encoding, done) {
      written += chunk.toString();
      events.push(`write ${chunk.toString()}`);
      done();
    },
  });
  return {
    terminal: createTerminal(input, output),
    input,
    events,
    written: () => written,
    type: (text: string | Buffer) => void input.write(text),
    end: () => void input.end(),
  };
}
