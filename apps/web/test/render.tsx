import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { vi } from 'vitest';
import { I18nProvider, type Locale } from '../src/shared/i18n';

/** Renderiza com o idioma fixado pela preferência do navegador, sem escolha guardada. */
export function renderIn(locale: Locale, ui: ReactNode) {
  localStorage.clear();
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue([locale]);
  return render(<I18nProvider>{ui}</I18nProvider>);
}
