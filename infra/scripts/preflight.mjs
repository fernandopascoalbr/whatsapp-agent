// Confere a configuração antes de subir o ambiente (contracts/environment.md). Informa apenas
// nomes de itens e motivos constantes: valores nunca são impressos.
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseEnv } from 'node:util';

export const SECRETS = [
  'EVOLUTION_API_KEY',
  'WEBHOOK_SECRET',
  'POSTGRES_PASSWORD',
  'APP_DB_PASSWORD',
];

/** Segredos opcionais: validados somente quando presentes. */
export const OPTIONAL_SECRETS = ['AI_TOKEN_KEY'];

const DEFAULT_FILE = fileURLToPath(new URL('../../.env', import.meta.url));

function secretProblem(name, value) {
  if (value === undefined) return 'ausente';
  if (value.trim() === '') return 'vazio';
  if (value.startsWith('CHANGE_ME')) return 'ainda com o valor de exemplo; troque';
  if (value.includes('$')) return 'não pode conter cifrão';
  if (name === 'POSTGRES_PASSWORD' && !/^[A-Za-z0-9_-]+$/.test(value)) {
    return 'aceita somente A-Z a-z 0-9 _ -';
  }
  return undefined;
}

function aiKeyProblem(value) {
  if (value === undefined || value === '') return undefined;
  if (!/^[0-9a-fA-F]{64}$/.test(value)) return 'deve ter 64 caracteres hexadecimais';
  return undefined;
}

function portProblem(value) {
  if (value === undefined || value === '') return undefined;
  const port = Number(value);
  if (!/^\d+$/.test(value) || port < 1024 || port > 65535) return 'deve ser inteiro de 1024 a 65535';
  return undefined;
}

/** Valores efetivos como o compose os vê: o shell prevalece sobre o arquivo. */
export function loadValues(file, shell) {
  let content;
  try {
    content = readFileSync(file, 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const values = content === undefined ? {} : parseEnv(content);
  for (const name of [...SECRETS, ...OPTIONAL_SECRETS, 'WEB_PORT']) {
    if (shell[name] !== undefined) values[name] = shell[name];
  }
  return { values, fileFound: content !== undefined };
}

export function findProblems(values) {
  const checks = SECRETS.map((name) => [name, secretProblem(name, values[name])]);
  checks.push(['AI_TOKEN_KEY', aiKeyProblem(values.AI_TOKEN_KEY)]);
  checks.push(['WEB_PORT', portProblem(values.WEB_PORT)]);
  return checks.filter(([, reason]) => reason !== undefined);
}

/** Devolve `true` se a configuração permite subir o ambiente. */
export function runPreflight({ file = DEFAULT_FILE, shell = process.env, log = console.error } = {}) {
  const { values, fileFound } = loadValues(file, shell);
  const problems = findProblems(values);
  if (problems.length === 0) return true;
  if (!fileFound) log('preflight: arquivo .env não encontrado; copie .env.example para .env.');
  log('preflight: itens de configuração com problema (veja .env.example):');
  for (const [name, reason] of problems) log(`  - ${name}: ${reason}`);
  return false;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  process.exitCode = runPreflight({ file: process.argv[2] }) ? 0 : 1;
}
