import { cleanup, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/app/App';
import { renderIn } from './render';

describe('página inicial', () => {
  // Nenhum teste sai da máquina: as chamadas ficam pendentes.
  beforeEach(() => vi.stubGlobal('fetch', () => new Promise(() => {})));
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('exibe o título do projeto', () => {
    renderIn('en', <App />);
    expect(screen.getByRole('heading', { level: 1, name: 'WhatsApp Agent' })).toBeTruthy();
  });
});
