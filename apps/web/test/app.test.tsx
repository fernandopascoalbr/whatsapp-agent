import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { App } from '../src/App';

describe('página inicial', () => {
  afterEach(cleanup);

  it('exibe o título do projeto', () => {
    render(<App />);
    expect(screen.getByRole('heading', { level: 1, name: 'WhatsApp Agent' })).toBeTruthy();
  });
});
