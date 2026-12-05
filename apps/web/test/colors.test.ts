// @vitest-environment node
// Regra `colors` (contracts/ui.md): cor somente em shared/theme/tokens.css. A única exceção é o
// fundo branco do QR code.
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const TOKENS = 'src/shared/theme/tokens.css';
const EXCEPTION = { file: 'src/features/session/QrCode.tsx', color: '#ffffff' };

const NAMED = `aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue
  blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson
  cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta
  darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray
  darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick
  floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey
  honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon
  lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink
  lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow
  lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple
  mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue
  mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid
  palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum
  powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen
  seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal
  thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen`.split(/\s+/);

const NAMED_COLOR = new RegExp(`(?<![\\w-])(${NAMED.join('|')})(?![\\w-])`, 'i');
const HEX = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])/gi;
const FUNCTION = /(?<![\w-])(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix)\(/gi;
const PALETTE =
  /(?<![\w-])(?:bg|text|border(?:-[trblxyse])?|ring(?:-offset)?|outline|fill|stroke|from|via|to|shadow|accent|caret|decoration|divide|placeholder)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})(?![\w-])/g;
/** Valor ou propriedade arbitrária do Tailwind: `bg-[...]` ou `[color:...]`. */
const ARBITRARY = /(?:-\[|(?<![\w\]])\[(?=[a-z-]+:))[^\]]*\]/g;

interface Piece {
  line: number;
  text: string;
  /** `true` onde um nome de cor é uma cor: declaração CSS ou valor de estilo. */
  styled: boolean;
}

const COLOR_ATTRIBUTES = ['style', 'color', 'fill', 'stroke', 'bgcolor'];

/** Somente o que está em textos do código: comentários e identificadores não são cores. */
function scriptPieces(file: string, source: string): Piece[] {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const pieces: Piece[] = [];
  function visit(node: ts.Node, styled: boolean) {
    let inside = styled;
    if (ts.isJsxAttribute(node)) inside ||= COLOR_ATTRIBUTES.includes(node.name.getText(tree));
    if (ts.isBinaryExpression(node) && /\.style\b/.test(node.left.getText(tree))) inside = true;
    if (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node) || ts.isJsxText(node)) {
      const { line } = tree.getLineAndCharacterOfPosition(node.getStart(tree));
      pieces.push({ line: line + 1, text: node.text, styled: inside });
    }
    ts.forEachChild(node, (child) => visit(child, inside));
  }
  visit(tree, false);
  return pieces;
}

const withoutComments = (source: string, pattern: RegExp) =>
  source.replace(pattern, (comment) => comment.replace(/[^\n]/g, ' '));

function markupPieces(file: string, source: string): Piece[] {
  const css = file.endsWith('.css');
  const clean = withoutComments(source, css ? /\/\*[\s\S]*?\*\//g : /<!--[\s\S]*?-->/g);
  return clean.split('\n').flatMap((text, index) => {
    const line = index + 1;
    // Em CSS, o nome só é cor no valor de uma declaração.
    const values = css
      ? [...text.matchAll(/(?:^|[;{\s])[\w-]+\s*:\s*([^;{}]+)(?=;|\}|$)/g)].map((m) => m[1] ?? '')
      : [...text.matchAll(/(?:style|content|color)\s*=\s*"([^"]*)"/gi)].map((m) => m[1] ?? '');
    return [
      { line, text, styled: false },
      ...values.map((value) => ({ line, text: value, styled: true })),
    ];
  });
}

export function findColors(file: string, source: string): string[] {
  const pieces = /\.[cm]?[jt]sx?$/.test(file)
    ? scriptPieces(file, source)
    : markupPieces(file, source);
  const found = new Set<string>();
  const hexes: string[] = [];
  for (const { line, text, styled } of pieces) {
    const report = (what: string) => found.add(`${file}:${line}: ${what}`);
    if (styled) {
      const named = NAMED_COLOR.exec(text);
      if (named) report(`cor nomeada ${named[1]}`);
    }
    for (const [hex] of text.matchAll(HEX)) {
      hexes.push(hex);
      report(`cor ${hex}`);
    }
    for (const [call] of text.matchAll(FUNCTION)) report(`função de cor ${call}`);
    for (const [name] of text.matchAll(PALETTE)) report(`paleta padrão ${name}`);
    for (const [value] of text.matchAll(ARBITRARY)) {
      const named = NAMED_COLOR.exec(value);
      if (named) report(`cor nomeada ${named[1]}`);
    }
  }
  if (file === EXCEPTION.file && hexes.length === 1 && hexes[0] === EXCEPTION.color) {
    // A ocorrência precisa vir comentada como exceção, em comentário de linha ou de bloco.
    if (/\/\/.*exceção|\/\*(?:(?!\*\/)[\s\S])*exceção/i.test(source)) {
      return [...found].filter((item) => !item.endsWith(`cor ${EXCEPTION.color}`));
    }
  }
  return [...found];
}

describe('regra colors (entradas sintéticas)', () => {
  for (const [name, file, source] of [
    ['hexadecimal curto', 'a.tsx', "const c = '#fff';"],
    ['hexadecimal em CSS', 'a.css', 'p { color: #1a2b3c; }'],
    ['hexadecimal em classe arbitrária', 'a.tsx', '<p className="bg-[#123456]" />'],
    ['rgb()', 'a.css', 'p { border-color: rgb(0 0 0); }'],
    ['hsl() em estilo', 'a.tsx', "<p style={{ color: 'hsl(1 2% 3%)' }} />"],
    ['oklch() em template', 'a.tsx', 'const c = `oklch(0.5 0.1 ${hue})`;'],
    ['nome em CSS', 'a.css', 'p {\n  color: red;\n}'],
    ['nome em atalho de CSS', 'a.css', 'p { border: 1px solid black; }'],
    ['nome em style do JSX', 'a.tsx', "<p style={{ background: 'white' }} />"],
    ['nome em atributo de cor', 'a.tsx', '<svg fill="tomato" />'],
    ['nome atribuído a style', 'a.ts', "element.style.color = 'navy';"],
    ['nome em valor arbitrário', 'a.tsx', '<p className="text-[red]" />'],
    ['nome em propriedade arbitrária', 'a.tsx', '<p className="[color:blue]" />'],
    ['paleta padrão branca', 'a.tsx', '<p className="text-white" />'],
    ['paleta padrão numerada', 'a.tsx', '<p className="hover:bg-red-500/50" />'],
    ['paleta padrão em borda lateral', 'a.tsx', "cn('border-t-slate-200')"],
    ['nome em style do HTML', 'index.html', '<body style="color: red">'],
    ['hexadecimal no HTML', 'index.html', '<meta name="theme-color" content="#000000">'],
  ]) {
    it(`reprova com arquivo e linha: ${name}`, () => {
      const found = findColors(file as string, source as string);
      expect(found.length).toBeGreaterThan(0);
      for (const item of found) expect(item).toMatch(new RegExp(`^${file}:\\d+: `));
    });
  }

  it('aprova tokens, palavras permitidas, comentários e textos comuns', () => {
    expect(
      findColors(
        'a.tsx',
        `// branco: #ffffff
         const a = <p className="bg-card text-card-foreground border-transparent fill-current" />;
         const b = 'text-inherit'; const url = '/#secao'; const word = 'red';`,
      ),
    ).toEqual([]);
    expect(
      findColors(
        'a.css',
        `/* white */ .red-box { color: var(--color-foreground); background: transparent; }`,
      ),
    ).toEqual([]);
  });

  const exception = (body: string) => findColors(EXCEPTION.file, body);

  it('aceita somente a ocorrência comentada do QR code, nesse arquivo', () => {
    const allowed = "// Exceção: o QR precisa de branco.\nconst a = 'bg-[#ffffff]';";
    expect(exception(allowed)).toEqual([]);
    expect(findColors('src/features/session/Outro.tsx', allowed)).toHaveLength(1);
    expect(exception("const a = 'bg-[#ffffff]';")).toHaveLength(1);
    expect(exception(`${allowed}\nconst b = '#ffffff';`)).toHaveLength(2);
    expect(exception("// Exceção\nconst a = '#000000';")).toHaveLength(1);
  });
});

describe('cores do repositório', () => {
  const web = fileURLToPath(new URL('../', import.meta.url));
  const files = [
    'index.html',
    ...readdirSync(`${web}src`, { recursive: true, encoding: 'utf8' })
      .filter((file) => /\.(tsx?|css)$/.test(file))
      .map((file) => `src/${file}`),
  ];

  it('nenhuma cor fora dos tokens em src/ e index.html', () => {
    expect(files).toContain(TOKENS);
    const found = files
      .filter((file) => file !== TOKENS)
      .flatMap((file) => findColors(file, readFileSync(`${web}${file}`, 'utf8')));
    expect(found).toEqual([]);
  });

  it('a exceção do QR code existe e é a única', () => {
    const source = readFileSync(`${web}${EXCEPTION.file}`, 'utf8');
    expect(source.split(EXCEPTION.color)).toHaveLength(2);
  });
});
