/** Contas sintéticas semeadas no armazenamento falso, e o login delas pela API. */
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { expect } from 'vitest';
import { hashPassword } from '../src/features/accounts/index.js';
import type { Role, StoredAccount } from '../src/storage/accounts.js';
import type { FakeStorage } from './fake-storage.js';

export const HEADER = ['x-requested-with', 'whatsapp-agent'] as const;
export const PASSWORD = 'SENTINELA-senha-sintetica';
export const ADMIN = 'sentinela.admin';
export const COMMON = 'sentinela.comum';

export interface Seed {
  name?: string;
  password?: string;
  role?: Role;
  active?: boolean;
  mustChangePassword?: boolean;
}

/** O hash é caro de propósito: um por senha basta aos testes. */
const hashes = new Map<string, Promise<string>>();

/** Grava a conta sem registrar chamadas, para os testes contarem só as da aplicação. */
export async function seedAccount(storage: FakeStorage, seed: Seed = {}): Promise<StoredAccount> {
  const { password = PASSWORD, role = 'administrator', active = true } = seed;
  const name = seed.name ?? (role === 'administrator' ? ADMIN : COMMON);
  let hash = hashes.get(password);
  if (!hash) hashes.set(password, (hash = hashPassword(password)));
  const account: StoredAccount = {
    id: `id-${name}`,
    name,
    passwordHash: await hash,
    role,
    active,
    mustChangePassword: seed.mustChangePassword ?? false,
    createdAt: new Date(),
  };
  storage.accounts.accounts.push(account);
  // Como na criação pelo comando: o administrador nasce com a conexão `operator`.
  if (role === 'administrator') storage.connections.administratorCreated(account.id);
  return account;
}

export const login = (app: NestExpressApplication, body: unknown) =>
  request(app.getHttpServer())
    .post('/api/session')
    .set(...HEADER)
    .send(body as object);

/** Entra e devolve o cookie, no formato do cabeçalho `cookie`. */
export async function signIn(
  app: NestExpressApplication,
  name: string = ADMIN,
  password: string = PASSWORD,
): Promise<string> {
  const response = await login(app, { name, password });
  expect(response.status).toBe(200);
  return String(response.headers['set-cookie']).split(';')[0] as string;
}

/** Semeia a conta e entra com ela. */
export async function signedIn(
  app: NestExpressApplication,
  storage: FakeStorage,
  seed: Seed = {},
): Promise<string> {
  const { name, passwordHash } = await seedAccount(storage, seed);
  expect(passwordHash).not.toContain(PASSWORD);
  const cookie = await signIn(app, name, seed.password);
  storage.accounts.calls = [];
  return cookie;
}
