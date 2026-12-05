// @vitest-environment node
// Contraste dos pares de texto e fundo do tema (FR-013, SC-004), calculado sobre tokens.css.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROLES = [
  'background',
  'foreground',
  'card',
  'card-foreground',
  'muted',
  'muted-foreground',
  'primary',
  'primary-foreground',
  'secondary',
  'secondary-foreground',
  'destructive',
  'destructive-foreground',
  'success',
  'success-foreground',
  'warning',
  'warning-foreground',
  'border',
  'input',
  'ring',
];
/** Não carregam texto. */
const NOT_TEXT = ['border', 'input', 'ring'];

type Tokens = Record<string, string>;

const parse = (css: string): Tokens =>
  Object.fromEntries(
    [...css.matchAll(/--color-([a-z-]+):\s*(#[0-9a-f]{6})\s*;/gi)].map((m) => [m[1], m[2]]),
  );

/** Luminância relativa da WCAG 2. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((start) => {
    const channel = parseInt(hex.slice(start, start + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(one: string, other: string): number {
  const [light, dark] = [luminance(one), luminance(other)].sort((a, b) => b - a) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

/** Pares `[texto, fundo]` exigidos pelo contrato para os tokens declarados. */
function pairs(tokens: Tokens): [string, string][] {
  const named = Object.keys(tokens)
    .filter((name) => `${name}-foreground` in tokens)
    .map((name): [string, string] => [`${name}-foreground`, name]);
  return [
    ...named,
    ['foreground', 'background'],
    ['muted-foreground', 'background'],
    ['muted-foreground', 'card'],
  ];
}

function problems(tokens: Tokens): string[] {
  const required = pairs(tokens);
  const found = required.flatMap(([text, back]) => {
    const [one, other] = [tokens[text], tokens[back]];
    if (!one || !other) return [`par ${text}/${back} incompleto`];
    const ratio = contrast(one, other);
    return ratio >= 4.5 ? [] : [`par ${text}/${back}: ${ratio.toFixed(2)}`];
  });
  const covered = new Set([...required.flat(), ...NOT_TEXT]);
  return [
    ...found,
    ...Object.keys(tokens)
      .filter((name) => !covered.has(name))
      .map((name) => `token ${name} sem par e não declarado como não textual`),
  ];
}

describe('contraste (entradas sintéticas)', () => {
  const base = { background: '#ffffff', foreground: '#000000', card: '#ffffff', 'muted-foreground': '#000000' };

  it('calcula a razão da WCAG', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrast('#ffffff', '#ffffff')).toBe(1);
    expect(contrast('#767676', '#ffffff')).toBeCloseTo(4.54, 2);
  });

  it('reprova par abaixo de 4,5', () => {
    const tokens = { ...base, primary: '#ffffff', 'primary-foreground': '#999999' };
    expect(problems(tokens)).toEqual(['par primary-foreground/primary: 2.85']);
  });

  it('reprova token solto, sem par nem declaração', () => {
    expect(problems({ ...base, enfeite: '#123456' })).toEqual([
      'token enfeite sem par e não declarado como não textual',
    ]);
  });
});

describe('tema do repositório', () => {
  const css = readFileSync(
    fileURLToPath(new URL('../src/shared/theme/tokens.css', import.meta.url)),
    'utf8',
  );

  it('desliga a paleta padrão e define cada papel em hexadecimal, uma única vez', () => {
    expect(css).toMatch(/@theme[^{]*\{[^}]*--color-\*:\s*initial;/);
    expect(Object.keys(parse(css)).sort()).toEqual([...ROLES].sort());
    for (const role of ROLES) expect(css.split(`--color-${role}:`)).toHaveLength(2);
  });

  it('todos os pares de texto e fundo atingem 4,5 para 1', () => {
    expect(problems(parse(css))).toEqual([]);
  });
});
