// @vitest-environment node
// Regra `literals` (contracts/ui.md): nenhum texto visível ou anunciado escrito fora do catálogo.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const TEXT_ATTRIBUTES = [
  'alt',
  'title',
  'placeholder',
  'label',
  'aria-label',
  'aria-description',
  'aria-valuetext',
];

const hasLetters = (text: string) => /\p{L}/u.test(text);

/**
 * Textos que uma expressão pode produzir como valor. Condições, argumentos de chamadas (como as
 * chaves do catálogo) e índices não são valores exibidos.
 */
function values(node: ts.Expression): ts.Node[] {
  if (ts.isStringLiteralLike(node)) return hasLetters(node.text) ? [node] : [];
  if (ts.isTemplateExpression(node)) {
    const fixed = [node.head, ...node.templateSpans.map((span) => span.literal)];
    return [
      ...(fixed.some((part) => hasLetters(part.text)) ? [node] : []),
      ...node.templateSpans.flatMap((span) => values(span.expression)),
    ];
  }
  if (ts.isConditionalExpression(node)) return [...values(node.whenTrue), ...values(node.whenFalse)];
  if (ts.isBinaryExpression(node)) {
    const operator = node.operatorToken.kind;
    if (operator === ts.SyntaxKind.AmpersandAmpersandToken) return values(node.right);
    if (
      [
        ts.SyntaxKind.BarBarToken,
        ts.SyntaxKind.QuestionQuestionToken,
        ts.SyntaxKind.PlusToken,
      ].includes(operator)
    ) {
      return [...values(node.left), ...values(node.right)];
    }
    return [];
  }
  if (
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isNonNullExpression(node) ||
    ts.isSatisfiesExpression(node)
  ) {
    return values(node.expression);
  }
  if (ts.isArrayLiteralExpression(node)) return node.elements.flatMap(values);
  return [];
}

export function findLiterals(file: string, source: string): string[] {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const found: string[] = [];
  const report = (node: ts.Node, kind: string) => {
    const { line } = tree.getLineAndCharacterOfPosition(node.getStart(tree));
    found.push(`${file}:${line + 1}: ${kind}`);
  };

  function visit(node: ts.Node) {
    if (ts.isJsxText(node) && hasLetters(node.text)) report(node, 'texto em JSX');
    if (ts.isJsxExpression(node) && node.expression && !ts.isJsxAttribute(node.parent)) {
      for (const literal of values(node.expression)) report(literal, 'literal em expressão JSX');
    }
    if (ts.isJsxAttribute(node) && node.initializer) {
      const name = node.name.getText(tree);
      const { initializer } = node;
      const expression = ts.isJsxExpression(initializer) ? initializer.expression : initializer;
      if (TEXT_ATTRIBUTES.includes(name) && expression) {
        for (const literal of values(expression as ts.Expression)) {
          report(literal, `atributo ${name}`);
        }
      }
    }
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      /(^|\.)document\.title$/.test(node.left.getText(tree))
    ) {
      for (const literal of values(node.right)) report(literal, 'document.title');
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  return found;
}

describe('regra literals (entradas sintéticas)', () => {
  for (const [name, source, kind] of [
    ['texto em JSX', 'const a = <p>Olá</p>;', 'texto em JSX'],
    ['literal em expressão', "const a = <p>{'Olá'}</p>;", 'literal em expressão JSX'],
    ['literal em condicional', "const a = <p>{x ? 'Sim' : 1}</p>;", 'literal em expressão JSX'],
    ['literal após &&', "const a = <p>{x && 'Sim'}</p>;", 'literal em expressão JSX'],
    ['literal após ??', "const a = <p>{x ?? 'Nada'}</p>;", 'literal em expressão JSX'],
    ['template', 'const a = <p>{`Total ${n}`}</p>;', 'literal em expressão JSX'],
    ['alt', 'const a = <img alt="Foto" />;', 'atributo alt'],
    ['title', 'const a = <i title="Dica" />;', 'atributo title'],
    ['placeholder', "const a = <input placeholder={'Nome'} />;", 'atributo placeholder'],
    ['label', 'const a = <X label="Nome" />;', 'atributo label'],
    ['aria-label', 'const a = <section aria-label="Área" />;', 'atributo aria-label'],
    ['aria-description', 'const a = <p aria-description="x" />;', 'atributo aria-description'],
    ['aria-valuetext', 'const a = <p aria-valuetext={x ? "a" : y} />;', 'atributo aria-valuetext'],
    ['document.title', "document.title = 'Página';", 'document.title'],
    ['window.document.title', 'window.document.title = `Página ${n}`;', 'document.title'],
  ]) {
    it(`reprova com arquivo e linha: ${name}`, () => {
      expect(findLiterals('a.tsx', `\n${source}`)).toEqual([`a.tsx:2: ${kind}`]);
    });
  }

  it('aprova textos do catálogo, dados, números e atributos não textuais', () => {
    const source = `
      const a = (
        <section aria-label={t('status.heading')} data-testid="x" className="flex">
          {t('a.b', { n })}: {count} · {state === 'connected' && <b>{t('c.d')}</b>} {'—'}
          <img src="data:," alt="" width={264} />
          <input type="password" autoComplete="off" />
          {names[locale]} {PRODUCT_NAME}
        </section>
      );
      document.title = t('page.title');
    `;
    expect(findLiterals('a.tsx', source)).toEqual([]);
  });
});

describe('textos do repositório', () => {
  const source = fileURLToPath(new URL('../src/', import.meta.url));
  const files = readdirSync(source, { recursive: true, encoding: 'utf8' }).filter(
    (file) => /\.tsx?$/.test(file) && !file.startsWith('shared/i18n/messages/'),
  );

  it('nenhum texto fora do catálogo em src/', () => {
    expect(files.length).toBeGreaterThan(0);
    const found = files.flatMap((file) => {
      const path = join(source, file);
      return findLiterals(relative(join(source, '..'), path), readFileSync(path, 'utf8'));
    });
    expect(found).toEqual([]);
  });
});
