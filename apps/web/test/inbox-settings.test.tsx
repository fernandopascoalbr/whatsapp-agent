// Ajustes da caixa de entrada (spec 005 US3): retenção, apagar tudo e o que a retenção não alcança.
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/app/App';
import { ADMIN, fakeBackend, PASSWORD } from './fake-backend';
import { renderIn } from './render';

describe('ajustes da caixa de entrada', () => {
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
  const days = () => screen.getByLabelText('Retention in days') as HTMLInputElement;
  const type = (value: string) => fireEvent.change(days(), { target: { value } });
  const puts = () => backend.calls.filter((c) => c.method === 'PUT' && c.url === '/api/inbox/retention');
  async function open() {
    renderIn('en', <App />);
    await advance(0);
    fireEvent.change(screen.getByLabelText('Access name'), { target: { value: ADMIN } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: PASSWORD } });
    await click('Sign in');
    await click('Settings');
  }

  it('mostra 30 dias por padrão, a promessa com o limite dos identificadores e a data da redefinição', async () => {
    backend.inbox.sealedAt = '2026-02-01T10:00:00.000Z';
    await open();
    expect(days().value).toBe('30');
    expect(screen.getByText('Messages are kept for 30 days and then deleted.')).toBeTruthy();
    expect(screen.getByText(/Contact identifiers kept by the WhatsApp integration/)).toBeTruthy();
    expect(screen.getByText(/History reset on .*Earlier history is no longer available\./)).toBeTruthy();
  });

  it('sem redefinição não há aviso de histórico anterior', async () => {
    await open();
    expect(screen.queryByText(/Earlier history/)).toBeNull();
  });

  for (const bad of ['0', '181', '-1', '1.5', 'abc', '']) {
    it(`recusa "${bad}" na tela, sem enviar`, async () => {
      await open();
      type(bad);
      await click('Save retention');
      expect(screen.getByRole('alert').textContent).toBe('Enter a whole number of days from 1 to 180.');
      expect(puts()).toHaveLength(0);
    });
  }

  for (const ok of ['31', '180']) {
    it(`aumentar para ${ok} não pede confirmação`, async () => {
      await open();
      type(ok);
      await click('Save retention');
      expect(puts()).toHaveLength(1);
      expect(JSON.parse(puts()[0]?.body ?? '{}')).toEqual({ days: Number(ok) });
      expect(screen.getByRole('status').textContent).toBe('Retention saved.');
    });
  }

  it('reduzir só envia depois da confirmação que diz o que será apagado', async () => {
    await open();
    type('1');
    await click('Save retention');
    expect(puts()).toHaveLength(0);
    expect(screen.getByText(/deletes the messages older than that/)).toBeTruthy();
    await click('Confirm');
    expect(puts()).toHaveLength(1);
    expect(JSON.parse(puts()[0]?.body ?? '{}')).toEqual({ days: 1, confirm: true });
    expect(backend.inbox.retentionDays).toBe(1);
  });

  it('cancelar a redução não envia nada', async () => {
    await open();
    type('7');
    await click('Save retention');
    await click('Cancel');
    expect(puts()).toHaveLength(0);
    expect(backend.inbox.retentionDays).toBe(30);
  });

  it('apagar tudo pede confirmação e depois apaga', async () => {
    backend.inbox.conversations = [{ id: 'c1' }];
    await open();
    await click('Delete all history');
    expect(screen.getByText(/deletes all messages, images, contacts and conversations/)).toBeTruthy();
    expect(backend.count('DELETE /api/inbox/history')).toBe(0);
    await click('Confirm');
    expect(backend.count('DELETE /api/inbox/history')).toBe(1);
    expect(JSON.parse(backend.calls.find((c) => c.method === 'DELETE')?.body ?? '{}')).toEqual({ confirm: true });
    expect(screen.getByRole('status').textContent).toBe('History deleted.');
  });
});
