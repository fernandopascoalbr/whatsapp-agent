// Interface do agente de IA (spec 006 US1, US5, US7): painel, provedores, configuração e aceite.
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/app/App';
import { ADMIN, failure, fakeBackend, PASSWORD } from './fake-backend';
import { renderIn } from './render';

const SECRET = 'SENTINELA-token-do-provedor';

describe('agente de IA', () => {
  let backend: ReturnType<typeof fakeBackend>;

  beforeEach(() => {
    vi.useFakeTimers();
    backend = fakeBackend();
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
  const put = (label: string | RegExp, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const calls = (method: string, url: string) =>
    backend.calls.filter((c) => c.method === method && c.url === url);
  async function open(locale: 'en' | 'es' = 'en') {
    renderIn(locale, <App />);
    await advance(0);
    put(locale === 'en' ? 'Access name' : 'Nombre de acceso', ADMIN);
    put(locale === 'en' ? 'Password' : 'Contraseña', PASSWORD);
    await click(locale === 'en' ? 'Sign in' : 'Entrar');
  }

  describe('painel e aceite', () => {
    it('mostra o cartão, o estado desligado e o aviso do FR-014 sem aceite', async () => {
      await open();
      expect(screen.getByRole('region', { name: 'AI agent' })).toBeTruthy();
      expect(screen.getByTestId('agent-state').textContent).toBe('The agent is off.');
      const notice = screen.getByRole('region', { name: 'Agent privacy notice' });
      expect(notice.textContent).toMatch(/free-text prompt/);
      expect(notice.textContent).toMatch(/Anthropic or OpenAI/);
      expect(notice.textContent).toMatch(/cost of each call are yours/);
      expect(notice.textContent).toMatch(/in your name/);
      expect(notice.textContent).toMatch(/cancel during a call/);
      expect((screen.getByLabelText('Agent on') as HTMLInputElement).disabled).toBe(true);
    });

    it('aceitar envia a versão vigente e libera o liga', async () => {
      backend.agent.overview.noticeVersion = 3;
      await open();
      await click('I understand and accept');
      expect(JSON.parse(calls('POST', '/api/agent/accept')[0]?.body ?? '{}')).toEqual({ version: 3 });
      expect(screen.queryByRole('region', { name: 'Agent privacy notice' })).toBeNull();
      expect((screen.getByLabelText('Agent on') as HTMLInputElement).disabled).toBe(false);
    });

    it('nova versão do aviso volta a exigir o aceite', async () => {
      backend.agent.overview.accepted = true;
      await open();
      expect(screen.queryByRole('region', { name: 'Agent privacy notice' })).toBeNull();
      backend.agent.overview.noticeVersion = 2;
      backend.agent.overview.accepted = false;
      await advance(10_000);
      expect(screen.getByRole('region', { name: 'Agent privacy notice' })).toBeTruthy();
    });

    it('faixa de pausa: retomar chama a rota e some; sem token válido mostra a recusa', async () => {
      backend.agent.overview.accepted = true;
      backend.agent.overview.pausedReason = 'auth';
      backend.agent.tokens.set('anthropic', 'x');
      backend.agent.unreadable.add('anthropic');
      await open();
      expect(screen.getByRole('region', { name: 'Agent paused' }).textContent).toMatch(/refused the token/);
      await click('Resume agent');
      expect(screen.getByText('Not resumed yet: fix the token first.')).toBeTruthy();
      backend.agent.unreadable.clear();
      await click('Resume agent');
      expect(screen.queryByRole('region', { name: 'Agent paused' })).toBeNull();
      expect(calls('POST', '/api/agent/resume')).toHaveLength(2);
    });

    it('idioma es', async () => {
      await open('es');
      expect(screen.getByRole('region', { name: 'Aviso de privacidad del agente' })).toBeTruthy();
      expect(screen.getByTestId('agent-state').textContent).toBe('El agente está apagado.');
    });
  });

  describe('provedores', () => {
    beforeEach(() => {
      backend.agent.overview.accepted = true;
    });
    const tab = () => click('Providers');

    it('o token digitado some do estado ao salvar e nunca aparece no DOM, nem a máscara vem do campo', async () => {
      await open();
      await tab();
      const input = screen.getByLabelText('Anthropic token') as HTMLInputElement;
      expect(input.value).toBe('');
      put('Anthropic token', SECRET);
      await click('Save Anthropic token');
      expect(JSON.parse(calls('PUT', '/api/agent/credentials/anthropic')[0]?.body ?? '{}')).toEqual({
        token: SECRET,
      });
      expect((screen.getByLabelText('Anthropic token') as HTMLInputElement).value).toBe('');
      expect(document.body.innerHTML).not.toContain(SECRET);
      expect(screen.getByTestId('mask-anthropic').textContent).toBe('••••1234');
      expect(screen.getByRole('button', { name: 'Replace Anthropic token' })).toBeTruthy();
    });

    it('recusa do provedor: mensagem sem o token e o campo já vazio', async () => {
      backend.agent.tokenFailure = failure(422, 'AI_TOKEN_REJECTED');
      await open();
      await tab();
      put('OpenAI token', SECRET);
      await click('Save OpenAI token');
      expect(screen.getByRole('alert').textContent).toBe('The provider rejected this token.');
      expect(document.body.innerHTML).not.toContain(SECRET);
      expect((screen.getByLabelText('OpenAI token') as HTMLInputElement).value).toBe('');
    });

    it('token curto não é enviado', async () => {
      await open();
      await tab();
      put('OpenAI token', 'curto');
      await click('Save OpenAI token');
      expect(screen.getByRole('alert').textContent).toBe('The token must have 8 to 512 characters.');
      expect(calls('PUT', '/api/agent/credentials/openai')).toHaveLength(0);
    });

    it('remover chama DELETE e volta a "sem token"', async () => {
      backend.agent.tokens.set('openai', 'x');
      await open();
      await tab();
      await click('Remove OpenAI token');
      expect(calls('DELETE', '/api/agent/credentials/openai')).toHaveLength(1);
      expect(screen.getByRole('button', { name: 'Save OpenAI token' })).toBeTruthy();
    });

    it('chave ausente: aviso e campos desabilitados; token ilegível pede substituição', async () => {
      backend.agent.available = false;
      backend.agent.tokens.set('openai', 'x');
      backend.agent.unreadable.add('openai');
      await open();
      await tab();
      expect(screen.getByRole('alert').textContent).toMatch(/Key missing/);
      expect((screen.getByLabelText('Anthropic token') as HTMLInputElement).disabled).toBe(true);
      expect(screen.getByText('The stored token cannot be read. Replace it.')).toBeTruthy();
    });
  });

  describe('configuração', () => {
    beforeEach(() => {
      backend.agent.overview.accepted = true;
    });
    const saved = () => JSON.parse(calls('PUT', '/api/agent')[0]?.body ?? '{}');

    it('salva o padrão com o modelo vazio como nulo e o prompt vazio como nulo', async () => {
      await open();
      await click('Save agent configuration');
      expect(saved()).toMatchObject({
        enabled: false,
        provider: 'anthropic',
        model: null,
        mode: 'approval',
        prompt: null,
        timezone: 'UTC',
      });
      expect(saved().windows).toHaveLength(7);
      expect(screen.getByRole('status').textContent).toBe('Configuration saved.');
    });

    it('contador de prompt e recusa acima de 4.000 sem enviar', async () => {
      await open();
      put('Prompt', 'a'.repeat(4001));
      expect(screen.getByTestId('prompt-counter').textContent).toMatch(/4,001 of 4,000/);
      await click('Save agent configuration');
      expect(screen.getByRole('alert').textContent).toBe('The prompt is over 4,000 characters.');
      expect(calls('PUT', '/api/agent')).toHaveLength(0);
    });

    it('fuso desconhecido, faixa invertida, sobreposta e acima de 3 são recusados na tela', async () => {
      await open();
      put('Time zone', 'Marte/Olimpo');
      await click('Save agent configuration');
      expect(screen.getByRole('alert').textContent).toMatch(/Unknown time zone/);
      put('Time zone', 'America/Sao_Paulo');
      put('Monday, range 1: end', '00:00');
      await click('Save agent configuration');
      expect(screen.getByRole('alert').textContent).toMatch(/Invalid hours/);
      put('Monday, range 1: start', '08:00');
      put('Monday, range 1: end', '12:00');
      await click('Add range on Monday');
      put('Monday, range 2: start', '11:00');
      put('Monday, range 2: end', '13:00');
      await click('Save agent configuration');
      expect(screen.getByRole('alert').textContent).toMatch(/Invalid hours/);
      put('Monday, range 2: start', '12:00');
      await click('Add range on Monday');
      await click('Add range on Monday').catch(() => undefined);
      expect(screen.queryByRole('button', { name: 'Add range on Monday' })).toBeNull();
      expect(calls('PUT', '/api/agent')).toHaveLength(0);
    });

    it('salva horários válidos em minutos, fuso, provedor, modo e liga', async () => {
      await open();
      fireEvent.click(screen.getByLabelText('Agent on'));
      fireEvent.change(screen.getByLabelText('Provider'), { target: { value: 'openai' } });
      fireEvent.change(screen.getByLabelText('Mode'), { target: { value: 'automatic' } });
      put('Model', ' meu-modelo ');
      put('Prompt', 'Seja breve.');
      put('Time zone', 'America/Sao_Paulo');
      put('Sunday, range 1: end', '12:30');
      await click('Remove Saturday, range 1');
      await click('Save agent configuration');
      const body = saved();
      expect(body).toMatchObject({
        enabled: true,
        provider: 'openai',
        mode: 'automatic',
        model: 'meu-modelo',
        prompt: 'Seja breve.',
        timezone: 'America/Sao_Paulo',
      });
      expect(body.windows[0]).toEqual([{ start: 0, end: 750 }]);
      expect(body.windows[6]).toEqual([]);
      expect(body.windows[1]).toEqual([{ start: 0, end: 1440 }]);
    });

    it('recusa do backend vira mensagem traduzida', async () => {
      backend.agent.saveFailure = failure(409, 'AGENT_NOT_READY');
      await open();
      await click('Save agent configuration');
      expect(screen.getByRole('alert').textContent).toMatch(/cannot be turned on or resumed/);
    });

    it('estado pausado aparece com o motivo', async () => {
      backend.agent.overview.pausedReason = 'token_unreadable';
      await open();
      expect(screen.getByTestId('agent-state').textContent).toBe(
        'The agent is paused. The stored token cannot be read.',
      );
    });
  });
});
