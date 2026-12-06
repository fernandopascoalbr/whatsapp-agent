// Contatos de resposta manual pela API (T026; FR-013, US6.1, US6.3). Armazenamento falso; o selo, a selagem e
// a cascata são provados no PostgreSQL real (test-storage/agent-manual.test.ts). Somente dados sintéticos.
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AGENT_NOTICE_VERSION } from '../src/storage/index.js';
import { AgentApp } from './agent-app.js';

const t = new AgentApp();
afterAll(() => t.stop());

const NUMBER = '5511900000001';
const GROUP = '120363000000000001@g.us';
const MISSING = '3f2b8c1e-6a4d-4b7e-9c10-0a1b2c3d4e5f';

describe('contato manual', () => {
  let ana: string;
  let bia: string;
  let contactId: string;
  let groupConversation: string;

  /** Guarda uma mensagem recebida de `chat` na conexão da conta `name`. */
  function collect(name: string, chat: string) {
    const scope = t.storage.connections.scope(`id-${name}`)!;
    scope.settings.collectFrom = new Date(0);
    t.storage.inbox.collect(
      scope.connection,
      scope.settings,
      true,
      true,
      {
        externalId: `in-${name}-${chat}`,
        fromMe: false,
        rawAt: new Date(Date.now() - 60_000),
        kind: 'text',
        text: 'SENTINELA-entrada',
        textTruncated: false,
        mediaBytes: null,
        chat: chat.includes('@')
          ? { kind: 'group', jid: chat, authorNumber: null, authorName: null }
          : { kind: 'direct', number: chat, name: null },
      },
      new Date(),
    );
  }
  const get = (path: string, cookie = ana) => t.call('get', path, cookie);
  const mark = (id: string, cookie = ana) => t.call('put', `/api/inbox/contacts/${id}/manual`, cookie).send();
  const unmark = (id: string, cookie = ana) => t.call('delete', `/api/inbox/contacts/${id}/manual`, cookie).send();
  const version = () => t.storage.agent.fake.configs.get('id-sentinela.ana')?.ruleVersion;

  beforeEach(async () => {
    await t.start();
    ana = await t.signIn({ name: 'sentinela.ana', role: 'common' });
    bia = await t.signIn({ name: 'sentinela.bia', role: 'common' });
    await t.inboxAccept(ana);
    await t.inboxAccept(bia);
    collect('sentinela.ana', NUMBER);
    collect('sentinela.ana', GROUP);
    collect('sentinela.bia', '5511900000002');
    contactId = (await get('/api/inbox/contacts')).body.items[0].id;
    groupConversation = (await get('/api/inbox/conversations')).body.items.find(
      (item: { kind: string }) => item.kind === 'group',
    ).id;
    await t.call('post', '/api/agent/accept', ana).send({ version: AGENT_NOTICE_VERSION });
  });
  afterEach(() => t.close());

  it('marca e desmarca de forma idempotente, e a lista mostra manual', async () => {
    expect((await get('/api/inbox/contacts')).body.items[0].manual).toBe(false);
    expect((await mark(contactId)).status).toBe(204);
    expect((await mark(contactId)).status).toBe(204);
    expect((await get('/api/inbox/contacts')).body.items[0]).toMatchObject({ number: NUMBER, manual: true });
    const direct = (await get('/api/inbox/conversations')).body.items.find((i: { kind: string }) => i.kind === 'direct');
    expect(direct.manual).toBe(true);
    expect((await unmark(contactId)).status).toBe(204);
    expect((await unmark(contactId)).status).toBe(204);
    expect((await get('/api/inbox/contacts')).body.items[0].manual).toBe(false);
  });

  it('o filtro manual=true lista só os marcados; valor inválido é 400', async () => {
    expect((await get('/api/inbox/contacts?manual=true')).body.items).toEqual([]);
    await mark(contactId);
    const marked = (await get('/api/inbox/contacts?manual=true')).body.items;
    expect(marked.map((item: { id: string }) => item.id)).toEqual([contactId]);
    expect((await get('/api/inbox/contacts?manual=talvez')).status).toBe(400);
  });

  it('a conversa em grupo não tem manual na lista', async () => {
    const group = (await get('/api/inbox/conversations')).body.items.find((i: { id: string }) => i.id === groupConversation);
    expect(group).not.toHaveProperty('manual');
  });

  it('grupo, inexistente, não UUID e contato de outra conta: 404 igual, sem marca', async () => {
    const other = (await get('/api/inbox/contacts', bia)).body.items[0].id;
    for (const id of [groupConversation, MISSING, 'nao-uuid', other]) {
      for (const call of [mark, unmark]) {
        const response = await call(id);
        expect(response.status).toBe(404);
        expect(response.body).toEqual({ error: { code: 'NOT_FOUND' } });
      }
    }
    expect((await get('/api/inbox/contacts?manual=true', bia)).body.items).toEqual([]);
    expect(t.storage.agent.marks.size).toBe(0);
  });

  it('só muda a regra quando a marca muda de fato', async () => {
    const before = version();
    await mark(contactId);
    expect(version()).toBe((before ?? 0) + 1);
    await mark(contactId);
    expect(version()).toBe((before ?? 0) + 1);
    await unmark(contactId);
    expect(version()).toBe((before ?? 0) + 2);
  });

  it('sem sessão: 401', async () => {
    const response = await t.call('put', `/api/inbox/contacts/${contactId}/manual`, 'sessao=invalida').send();
    expect(response.status).toBe(401);
  });
});
