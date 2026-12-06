// Leiaute em um navegador real (contracts/ui.md), em todas as telas, larguras e idiomas.
import type { Page } from '@playwright/test';
import { expect, LOCALES, SCREENS, test, text } from './fixtures';

const WIDTHS = [320, 768, 1280, 1920];
/** 48rem. */
const READING_WIDTH = 768;
const CONTROLS = 'button, input, select, textarea, a[href]';

/** Elementos visíveis fora da largura da janela ou com conteúdo cortado. */
const broken = (page: Page) =>
  page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const found: string[] = [];
    for (const element of document.body.querySelectorAll<HTMLElement>('*')) {
      const box = element.getBoundingClientRect();
      if (box.width === 0 && box.height === 0) continue;
      const name = `${element.tagName.toLowerCase()} "${(element.textContent ?? '').slice(0, 40)}"`;
      if (box.left < -0.5 || box.right > width + 0.5) found.push(`fora da largura: ${name}`);
      const style = getComputedStyle(element);
      if (element.clientWidth > 0 && element.scrollWidth > element.clientWidth + 1) {
        found.push(`conteúdo mais largo que o elemento (${style.overflowX}): ${name}`);
      }
      if (element.tagName === 'BUTTON' && element.scrollHeight > element.clientHeight + 1) {
        found.push(`texto cortado: ${name}`);
      }
    }
    return found;
  });

/** Caixas dos controles visíveis. */
const controls = (page: Page) =>
  page.locator(CONTROLS).evaluateAll((elements) =>
    elements.map((element) => {
      const { left, top, right, bottom, height } = element.getBoundingClientRect();
      return { name: element.textContent || element.tagName, left, top, right, bottom, height };
    }),
  );

for (const width of WIDTHS) {
  for (const locale of LOCALES) {
    test.describe(`${width} pontos, ${locale}`, () => {
      test.use({ viewport: { width, height: 800 }, locale: locale === 'es' ? 'es-ES' : 'en-US' });

      for (const screen of SCREENS) {
        test(screen.name, async ({ page, api }) => {
          await screen.open(page, api, locale);

          const scroll = await page.evaluate(
            () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
          );
          expect(scroll, 'rolagem horizontal').toBe(0);
          expect(await broken(page)).toEqual([]);

          const boxes = await controls(page);
          expect(boxes.length).toBeGreaterThanOrEqual(2);
          for (const [index, one] of boxes.entries()) {
            if (width < 768) expect(one.height, one.name).toBeGreaterThanOrEqual(44);
            for (const other of boxes.slice(index + 1)) {
              const overlap =
                one.left < other.right - 0.5 &&
                other.left < one.right - 0.5 &&
                one.top < other.bottom - 0.5 &&
                other.top < one.bottom - 0.5;
              expect(overlap, `${one.name} sobre ${other.name}`).toBe(false);
            }
          }

          const main = await page.getByRole('main').boundingBox();
          expect(main?.width).toBeLessThanOrEqual(READING_WIDTH);
          if (width > READING_WIDTH) {
            const left = main?.x ?? 0;
            expect(Math.abs(left - (width - left - (main?.width ?? 0))), 'centralizado').toBeLessThan(2);
          }

          const qr = page.getByRole('img', { name: text(locale, 'session.qrAlt') });
          if ((await qr.count()) > 0) {
            const box = await qr.boundingBox();
            expect(box?.width).toBeGreaterThanOrEqual(240);
            expect(box?.width).toBeLessThanOrEqual(264);
            expect(box?.height).toBeCloseTo(box?.width ?? 0, 0);
            const frame = await qr.evaluate((image) => {
              const parent = image.parentElement as HTMLElement;
              const [outer, inner] = [parent, image].map((node) => node.getBoundingClientRect()) as [
                DOMRect,
                DOMRect,
              ];
              return {
                background: getComputedStyle(parent).backgroundColor,
                margin: Math.min(inner.left - outer.left, outer.right - inner.right, inner.top - outer.top, outer.bottom - inner.bottom),
              };
            });
            expect(frame.background).toBe('rgb(255, 255, 255)');
            expect(frame.margin, 'margem clara').toBeGreaterThanOrEqual(8);
          }

          // Cada célula sob o próprio cabeçalho.
          if ((await page.getByRole('table').count()) > 0) {
            const columns = await page.getByRole('table').evaluate((table) =>
              [...table.querySelectorAll('tr')].map((row) =>
                [...row.children].map((cell) => Math.round(cell.getBoundingClientRect().left)),
              ),
            );
            for (const row of columns) expect(row).toEqual(columns[0]);
            expect(columns[0]).toHaveLength(3);
          }
        });
      }
    });
  }
}
