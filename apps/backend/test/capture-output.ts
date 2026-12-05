import { format } from 'node:util';
import { vi } from 'vitest';

export interface Capture {
  text(): string;
  restore(): void;
}

/** Captura tudo o que iria para stdout e stderr, inclusive via `console`. */
export function captureOutput(): Capture {
  let output = '';
  const spies = [process.stdout, process.stderr].map((stream) =>
    vi.spyOn(stream, 'write').mockImplementation((chunk: string | Uint8Array) => {
      output += typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString();
      return true;
    }),
  );
  const consoleSpies = (['log', 'info', 'warn', 'error', 'debug', 'trace'] as const).map((name) =>
    vi.spyOn(console, name).mockImplementation((...values: unknown[]) => {
      output += `${format(...values)}\n`;
    }),
  );
  return {
    text: () => output,
    restore: () => [...spies, ...consoleSpies].forEach((spy) => spy.mockRestore()),
  };
}
