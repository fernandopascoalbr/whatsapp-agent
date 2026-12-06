// Interface do agente (spec 006 US4, US6, US7): pendentes, registro e marca de resposta manual.
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/app/App';
import { ADMIN, failure, fakeBackend, message, PASSWORD } from './fake-backend';
import { renderIn } from './render';

const AT = '2026-01-01T12:00:00.000Z';
const draft = (id: string, text: string) => ({
  id,
  conversationId: 'c1',
  text,
  createdAt: AT,
  expiresAt: AT,
});

describe('agente: pendentes, registro e resposta manual', () => {
  let backend: ReturnType<typeof fakeBackend>;

  beforeEach(() => {
    vi.useFakeTimers();
    backend = fakeBackend();
    backend.agent.overview.accepted = true;
    vi.stubGlobal('fetch', backend.fetch);
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
  const click = async (name: string | RegExp) => {
    fireEvent.click(screen.getByRole('button', { name }));
    await advance(0);
  };
  async function open(locale: 'en' | 'es' = 'en') {
    renderIn(locale, <App />);
    await advance(0);
    fireEvent.change(screen.getByLabelText(locale === 'en' ? 'Access name' : 'Nombre de acceso'), {
      target: { value: ADMIN },
    });
    fireEvent.change(screen.getByLabelText(locale === 'en' ? 'Password' : 'Contraseña'), {
      target: { value: PASSWORD },
    });
    await click(locale === 'en' ? 'Sign in' : 'Entrar');
  }
  const calls = (method: string, pattern: RegExp) =>
    backend.calls.filter((c) => c.method === method && pattern.test(c.url));

  describe('Pendentes', () => {
    beforeEach(() => {
      backend.agent.drafts = [draft('d1', 'Olá, tudo bem?'), draft('d2', 'Segunda')];
    });

    it('lista, edita e aprova enviando só o texto editado', async () => {
      await open();
      await click('Pending');
      const boxes = screen.getAllByLabelText('Reply text') as HTMLTextAreaElement[];
      expect(boxes.map((b) => b.value)).toEqual(['Olá, tudo bem?', 'Segunda']);
      fireEvent.change(boxes[0] as HTMLElement, { target: { value: 'Texto editado' } });
      fireEvent.click(screen.getAllByRole('button', { name: 'Approve and send' })[0] as HTMLElement);
      await advance(0);
      const [post] = calls('POST', /\/api\/agent\/drafts\/d1\/approve/);
      expect(JSON.parse(post?.body ?? '{}')).toEqual({ text: 'Texto editado' });
      expect(screen.getByText('Reply sent.')).toBeTruthy();
    });

    it('aprovar sem editar não envia texto; rejeitar chama a rota', async () => {
      await open();
      await click('Pending');
      fireEvent.click(screen.getAllByRole('button', { name: 'Approve and send' })[1] as HTMLElement);
      await advance(0);
      expect(JSON.parse(calls('POST', /d2\/approve/)[0]?.body ?? 'x')).toEqual({});
      await click('Reject');
      expect(calls('POST', /d1\/reject/)).toHaveLength(1);
      expect(screen.getByText('Draft rejected.')).toBeTruthy();
    });

    it('texto vazio ou acima de 4.096 não chama a API', async () => {
      await open();
      await click('Pending');
      const box = () => screen.getAllByLabelText('Reply text')[0] as HTMLElement;
      for (const value of ['', 'a'.repeat(4097)]) {
        fireEvent.change(box(), { target: { value } });
        fireEvent.click(screen.getAllByRole('button', { name: 'Approve and send' })[0] as HTMLElement);
        await advance(0);
        expect(screen.getByText('The reply must have 1 to 4,096 characters.')).toBeTruthy();
      }
      expect(calls('POST', /approve/)).toHaveLength(0);
    });

    it('clique duplo envia uma única aprovação', async () => {
      await open();
      await click('Pending');
      const approve = screen.getAllByRole('button', { name: 'Approve and send' })[0] as HTMLElement;
      fireEvent.click(approve);
      fireEvent.click(approve);
      await advance(0);
      expect(calls('POST', /d1\/approve/)).toHaveLength(1);
    });

    it('rascunho indisponível mostra a mensagem e some na consulta seguinte', async () => {
      await open();
      await click('Pending');
      backend.agent.drafts = [draft('d2', 'Segunda')];
      fireEvent.click(screen.getAllByRole('button', { name: 'Approve and send' })[0] as HTMLElement);
      await advance(0);
      expect(screen.getByText('This draft is no longer available.')).toBeTruthy();
      await advance(10_000);
      expect(screen.getAllByLabelText('Reply text')).toHaveLength(1);
    });

    it('consulta a cada 10 s só com a aba aberta', async () => {
      await open();
      await click('Pending');
      const before = calls('GET', /\/api\/agent\/drafts/).length;
      backend.agent.drafts.push(draft('d3', 'Terceira'));
      await advance(10_000);
      expect(screen.getAllByLabelText('Reply text')).toHaveLength(3);
      await click('Log');
      const after = calls('GET', /\/api\/agent\/drafts/).length;
      await advance(30_000);
      expect(after).toBeGreaterThan(before);
      expect(calls('GET', /\/api\/agent\/drafts/)).toHaveLength(after);
    });

    it('falha de envio da integração vira alerta', async () => {
      backend.agent.approveFailure = failure(409, 'SESSION_NOT_CONNECTED');
      await open();
      await click('Pending');
      fireEvent.click(screen.getAllByRole('button', { name: 'Approve and send' })[0] as HTMLElement);
      await advance(0);
      expect(screen.getAllByRole('alert').length).toBeGreaterThan(0);
    });
  });

  describe('Registro', () => {
    it('mostra estado e motivo sem texto, em en e es, com paginação', async () => {
      backend.agent.runs = [
        { id: 'r0', conversationId: 'c1', state: 'ignored', reason: 'out_of_window', mode: 'approval', at: AT },
        { id: 'r1', conversationId: 'c1', state: 'sent', reason: null, mode: 'automatic', at: AT },
        ...Array.from({ length: 30 }, (_, n) => ({
          id: `p${n}`,
          conversationId: 'c1',
          state: 'expired',
          reason: null,
          mode: 'approval',
          at: AT,
        })),
      ];
      await open();
      await click('Log');
      expect(screen.getByText('Ignored')).toBeTruthy();
      expect(screen.getByText('Reason: outside the reply hours')).toBeTruthy();
      expect(screen.getByText('Sent')).toBeTruthy();
      expect(screen.getAllByText('Expired')).toHaveLength(28);
      await click('Show older records');
      expect(screen.getAllByText('Expired')).toHaveLength(30);
    });

    it('idioma es', async () => {
      backend.agent.runs = [
        { id: 'r0', conversationId: 'c1', state: 'failed', reason: 'quota', mode: 'automatic', at: AT },
      ];
      await open('es');
      await click('Registro');
      expect(screen.getByText('Fallido')).toBeTruthy();
      expect(screen.getByText('Motivo: cuota del proveedor agotada')).toBeTruthy();
      expect(screen.getByText('Automático')).toBeTruthy();
    });
  });

  describe('Resposta manual', () => {
    beforeEach(() => {
      backend.inbox.accepted = true;
      const direct = (id: string, extra: object = {}) => ({
        id,
        kind: 'direct',
        name: `Contato ${id}`,
        number: null,
        contactId: `k-${id}`,
        manual: false,
        lastAt: AT,
        last: null,
        ...extra,
      });
      backend.inbox.conversations = [
        direct('c1'),
        { id: 'g1', kind: 'group', name: 'Grupo g1', number: null, lastAt: AT, last: null },
      ];
      backend.inbox.contacts = [
        { id: 'k-c1', conversationId: 'c1', name: 'Contato c1', number: null, manual: false },
        { id: 'k-c2', conversationId: 'c2', name: 'Contato c2', number: null, manual: true },
      ];
      backend.inbox.messages.set('c1', [message('m1', { text: 'oi' })]);
      backend.inbox.messages.set('g1', [message('m2', { text: 'grupo', authorName: 'Ana' })]);
    });

    it('contatos: marca, desmarca e filtra os manuais', async () => {
      await open();
      await click('Contacts');
      expect(screen.getAllByText('Manual reply')).toHaveLength(1);
      await click('Mark as manual reply: Contato c1');
      expect(calls('PUT', /contacts\/k-c1\/manual/)).toHaveLength(1);
      expect(screen.getAllByText('Manual reply')).toHaveLength(2);
      fireEvent.click(screen.getByLabelText('Only manual-reply contacts'));
      await advance(0);
      expect(backend.calls.some((c) => /contacts\?.*manual=true/.test(c.url))).toBe(true);
      await click('Remove manual reply: Contato c1');
      expect(calls('DELETE', /contacts\/k-c1\/manual/)).toHaveLength(1);
      expect(screen.queryByText('Contato c1')).toBeNull();
    });

    it('conversa individual tem o controle no cabeçalho; grupo não tem', async () => {
      await open();
      await click(/Contato c1/);
      await click('Mark as manual reply');
      expect(calls('PUT', /contacts\/k-c1\/manual/)).toHaveLength(1);
      expect(screen.getByText('Manual reply')).toBeTruthy();
      await click('Remove manual reply');
      expect(screen.queryByText('Manual reply')).toBeNull();
      await click('Back to the list');
      await click(/Grupo g1/);
      expect(screen.queryByRole('button', { name: /manual reply/i })).toBeNull();
    });
  });
});
