// Apoio das verificações reais (test:storage e test:environment). Só módulos do Node.
import { spawn } from 'node:child_process';
import { statfsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('../../', import.meta.url));

/** Abaixo disto nada é construído nem baixado (plan "Orçamento de disco"). */
export const MIN_FREE_BYTES = 1.5 * 1024 ** 3;

export function freeBytes(path = ROOT) {
  const { bavail, bsize } = statfsSync(path);
  return bavail * bsize;
}

/**
 * Executa um comando. Com `capture`, devolve a saída em vez de repassá-la. Nunca rejeita: o chamador
 * decide pelo código de saída.
 */
export function run(command, args, { env = process.env, capture = false, cwd = ROOT } = {}) {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      cwd,
      env,
      stdio: capture ? ['ignore', 'pipe', 'pipe'] : ['ignore', 'inherit', 'inherit'],
    });
    const out = [];
    const err = [];
    child.stdout?.on('data', (chunk) => out.push(chunk));
    child.stderr?.on('data', (chunk) => err.push(chunk));
    const finish = (code) =>
      resolve({ code, stdout: Buffer.concat(out).toString(), stderr: Buffer.concat(err).toString() });
    child.on('error', () => finish(127));
    child.on('close', (code) => finish(code ?? 1));
  });
}
