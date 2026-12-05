// Regra `catalog` (contracts/ui.md): toda chave presente e não vazia nos dois idiomas, com os mesmos
// parâmetros. A falha nomeia o idioma e a chave.
import { describe, expect, it } from 'vitest';
import { en } from '../src/shared/i18n/messages/en';
import { es } from '../src/shared/i18n/messages/es';

type Catalogs = Record<string, Record<string, string>>;

const parameters = (text: string) =>
  [...new Set([...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]))].sort().join(', ');

function findCatalogProblems(catalogs: Catalogs): string[] {
  const keys = new Set(Object.values(catalogs).flatMap((catalog) => Object.keys(catalog)));
  const problems: string[] = [];
  for (const key of keys) {
    const expected = Object.values(catalogs)
      .map((catalog) => catalog[key])
      .find((text) => text?.trim());
    for (const [locale, catalog] of Object.entries(catalogs)) {
      const text = catalog[key];
      if (text === undefined) problems.push(`${locale}: ${key} ausente`);
      else if (text.trim() === '') problems.push(`${locale}: ${key} vazia`);
      else if (parameters(text) !== parameters(expected ?? '')) {
        problems.push(`${locale}: ${key} com parâmetros diferentes`);
      }
    }
  }
  return problems;
}

describe('regra catalog (entradas sintéticas)', () => {
  const base = { 'a.b': 'Text {name}', 'c.d': 'Other' };

  it('aprova catálogos completos', () => {
    expect(findCatalogProblems({ en: base, es: { 'a.b': '{name}: texto', 'c.d': 'Otro' } })).toEqual(
      [],
    );
  });

  for (const [name, broken, problem] of [
    ['chave ausente', { 'a.b': '{name}' }, 'es: c.d ausente'],
    ['chave vazia', { 'a.b': '{name}', 'c.d': '' }, 'es: c.d vazia'],
    ['chave só com espaços', { 'a.b': '{name}', 'c.d': '  ' }, 'es: c.d vazia'],
    ['parâmetro faltando', { 'a.b': 'texto', 'c.d': 'Otro' }, 'es: a.b com parâmetros diferentes'],
    ['parâmetro trocado', { 'a.b': '{nombre}', 'c.d': 'Otro' }, 'es: a.b com parâmetros diferentes'],
  ] as const) {
    it(`reprova: ${name}`, () => {
      expect(findCatalogProblems({ en: base, es: broken })).toEqual([problem]);
    });
  }

  it('reprova chave que só existe no segundo idioma', () => {
    const found = findCatalogProblems({ en: base, es: { ...base, 'e.f': 'x' } });
    expect(found).toEqual(['en: e.f ausente']);
  });
});

describe('catálogos do repositório', () => {
  it('en e es completos e com os mesmos parâmetros', () => {
    expect(Object.keys(en).length).toBeGreaterThan(0);
    expect(findCatalogProblems({ en, es })).toEqual([]);
  });
});
