// Conferência de resíduo (FR-019d, O2, O4): remove o que a plataforma criou e nenhum vínculo
// vigente nomeia; nunca o vigente nem o que não é dela.
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { ResidueService } from '../src/features/connections/index.js';
import { HEADER, seedAccount, signIn } from './accounts.js';
import { captureOutput, type Capture } from './capture-output.js';
import { FakeEvolution } from './fake-evolution.js';
import { MESSAGE_DATA } from './notice-data.js';
import { FakeStorage } from './fake-storage.js';
import { TEST_SECRETS, testEnv } from './test-env.js';

const hex = (digit: string) => `wa-${digit.repeat(32)}`;
const OLD = hex('1');
const OTHER_OLD = hex('2');
const ENDING = hex('3');
const FOREIGN = ['outra-instancia', 'wa-curto', `WA-${'a'.repeat(32)}`, `wa-${'g'.repeat(32)}`, `${hex('4')}x`];
const A = 'sentinela.ana';
const LIST = 'GET /instance/fetchInstances';

const evolution = new FakeEvolution(TEST_SECRETS.EVOLUTION_API_KEY);

describe('conferência de resíduo', () => {
  let storage: FakeStorage;
  let app: NestExpressApplication;
  let capture: Capture;
  let residue: ResidueService;

  beforeAll(() => evolution.start());
  afterAll(() => evolution.stop());

  beforeEach(async () => {
    evolution.reset();
    storage = new FakeStorage();
    app = await createApp(testEnv({ EVOLUTION_BASE_URL: evolution.url }), storage);
    await app.init();
    residue = app.get(ResidueService);
    capture = captureOutput();
  });

  afterEach(async () => {
    const output = capture.text();
    capture.restore();
    vi.useRealTimers();
    vi.restoreAllMocks();
    residue.stop();
    await app.close();
    expect(output).not.toMatch(/sentinela|wa-[0-9a-f]{32}/i);
  });

  async function member(name: string = A) {
    const { id } = await seedAccount(storage, { name, role: 'common' });
    return { id, cookie: await signIn(app, name) };
  }

  const pair = (cookie: string) =>
    request(app.getHttpServer())
      .post('/api/whatsapp/session/pairing')
      .set(...HEADER)
      .set('cookie', cookie)
      .then((response) => response);
  const notify = (instance: string) =>
    request(app.getHttpServer())
      .post('/webhooks/evolution')
      .set('x-webhook-secret', TEST_SECRETS.WEBHOOK_SECRET)
      .send({ event: 'messages.upsert', instance, data: MESSAGE_DATA, date_time: 'SENTINELA-HORARIO' });
  const linkOf = (id: string) => storage.connections.list.find((c) => c.accountId === id)?.link;
  const deletes = () => evolution.routes().filter((route) => route.startsWith('DELETE /instance/delete/'));
  const names = () => [...evolution.instances.keys()].sort();
  const empty = { total: 0, lastReceivedAt: null, types: {} };

  /** Conta com vínculo `linked` e a instância dela. */
  async function linked(name: string = A) {
    const a = await member(name);
    await pair(a.cookie);
    return { ...a, name: linkOf(a.id)!.name };
  }

  it('remove instâncias da plataforma não vigentes (wa- e operator) e mantém o resto', async () => {
    const a = await linked();
    for (const name of [OLD, OTHER_OLD, 'operator', ...FOREIGN]) evolution.instances.set(name, 'open');
    await residue.sweep();
    expect(names()).toEqual([a.name, ...FOREIGN].sort());
    expect(evolution.routes()).toContain(`DELETE /instance/logout/${OLD}`);
    expect(linkOf(a.id)).toEqual({ name: a.name, state: 'linked' });
  });

  it('nunca remove vínculo vigente: linked ou ending; creating sem criação em curso é resíduo', async () => {
    const a = await linked();
    const b = await seedAccount(storage, { name: 'sentinela.bia', role: 'common' });
    storage.connections.list.push({
      accountId: b.id,
      link: { name: ENDING, state: 'ending' },
      notices: structuredClone(empty),
    });
    evolution.instances.set(ENDING, 'close');
    const c = await seedAccount(storage, { name: 'sentinela.cai', role: 'common' });
    storage.connections.list.push({
      accountId: c.id,
      link: { name: OLD, state: 'creating' },
      notices: structuredClone(empty),
    });
    evolution.instances.set(OLD, 'connecting');
    await residue.sweep();
    expect(names()).toEqual([a.name, ENDING].sort());
  });

  it('criação retida entre listar e ler: o nome pendente não é removido', async () => {
    const a = await member();
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const confirm = storage.connections.confirmLink.bind(storage.connections);
    vi.spyOn(storage.connections, 'confirmLink').mockImplementationOnce(async (name) => {
      await gate;
      return confirm(name);
    });
    const pairing = pair(a.cookie);
    await vi.waitFor(() => expect(evolution.instances.size).toBe(1));
    const [name] = evolution.instances.keys();
    await vi.waitFor(() => expect(linkOf(a.id)).toEqual({ name, state: 'creating' }));
    await residue.sweep();
    expect(evolution.instances.has(name!)).toBe(true);
    release();
    expect((await pairing).status).toBe(200);
    expect(linkOf(a.id)).toEqual({ name, state: 'linked' });
  });

  it('criação interrompida sem limpar o vínculo: deixa de valer e a instância vira resíduo', async () => {
    const a = await member();
    vi.spyOn(storage.connections, 'confirmLink').mockRejectedValueOnce(new Error('queda'));
    vi.spyOn(storage.connections, 'clearLink').mockRejectedValueOnce(new Error('queda'));
    await pair(a.cookie);
    expect(linkOf(a.id)?.state).toBe('creating');
    await residue.sweep();
    expect(evolution.instances.size).toBe(0);
  });

  it('O2, O4: operator com a tabela vazia nunca é removido; havendo conexão, é resíduo', async () => {
    evolution.instances.set('operator', 'open');
    expect(storage.connections.list).toHaveLength(0);
    await residue.sweep();
    expect(names()).toEqual(['operator']);
    const a = await linked();
    await residue.sweep();
    expect(names()).toEqual([a.name]);
  });

  it('operator vigente (conexão do administrador) é mantido', async () => {
    await seedAccount(storage);
    evolution.instances.set('operator', 'open');
    await residue.sweep();
    expect(names()).toEqual(['operator']);
  });

  describe('aviso de nome que não é vínculo vigente', () => {
    it('recebe 404 e pede a remoção uma vez', async () => {
      await linked();
      evolution.instances.set(OLD, 'open');
      expect((await notify(OLD)).status).toBe(404);
      await vi.waitFor(() => expect(evolution.instances.has(OLD)).toBe(false));
      expect(evolution.routes().filter((route) => route.endsWith(OLD))).toEqual([
        `DELETE /instance/logout/${OLD}`,
        `DELETE /instance/delete/${OLD}`,
      ]);
    });

    it('nome fora do formato da plataforma recebe 404 e nada é removido', async () => {
      evolution.instances.set('outra-instancia', 'open');
      expect((await notify('outra-instancia')).status).toBe(404);
      await residue.sweep();
      expect(deletes()).toEqual([]);
      expect(names()).toEqual(['outra-instancia']);
    });

    it('aviso de vínculo vigente é contado e nada é removido', async () => {
      const a = await linked();
      expect((await notify(a.name)).status).toBe(200);
      expect(deletes()).toEqual([]);
    });
  });

  describe('falhas', () => {
    it('remoção que falha repete na volta seguinte, sem bloquear conta', async () => {
      await linked();
      const b = await member('sentinela.bia');
      evolution.instances.set(OLD, 'open');
      evolution.routeStatus.set(`DELETE /instance/delete/${OLD}`, 500);
      await residue.sweep();
      expect(evolution.instances.has(OLD)).toBe(true);
      expect((await pair(b.cookie)).status).toBe(200);
      expect(linkOf(b.id)?.state).toBe('linked');
      evolution.routeStatus.clear();
      await residue.sweep();
      expect(evolution.instances.has(OLD)).toBe(false);
    });

    it('integração fora: nada é removido, não lança, e a volta seguinte conclui', async () => {
      await linked();
      evolution.instances.set(OLD, 'open');
      evolution.forcedStatus = 503;
      await residue.sweep();
      expect(deletes()).toEqual([]);
      evolution.forcedStatus = undefined;
      await residue.sweep();
      expect(evolution.instances.has(OLD)).toBe(false);
    });

    it('armazenamento fora: nada é removido, e a volta seguinte conclui', async () => {
      await linked();
      evolution.instances.set(OLD, 'open');
      storage.available = false;
      await residue.sweep();
      expect(deletes()).toEqual([]);
      storage.available = true;
      await residue.sweep();
      expect(evolution.instances.has(OLD)).toBe(false);
    });
  });

  describe('agenda', () => {
    it('conferências não se sobrepõem', async () => {
      evolution.instances.set(OLD, 'open');
      const held = evolution.hold(LIST);
      const first = residue.sweep();
      await held.arrived;
      await residue.sweep();
      expect(evolution.routes().filter((route) => route === LIST)).toHaveLength(1);
      await held.respond();
      await first;
    });

    it('confere na subida e a cada 60 s, até parar', () => {
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
      const sweep = vi.spyOn(residue, 'sweep').mockResolvedValue();
      residue.start();
      residue.start();
      expect(sweep).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(59_999);
      expect(sweep).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(1);
      expect(sweep).toHaveBeenCalledTimes(2);
      residue.stop();
      vi.advanceTimersByTime(180_000);
      expect(sweep).toHaveBeenCalledTimes(2);
    });
  });
});
