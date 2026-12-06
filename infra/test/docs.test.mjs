import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = (path) => (existsSync(`${root}${path}`) ? readFileSync(`${root}${path}`, 'utf8') : '');

const readme = read('README.md');
const architecture = read('docs/architecture.md');
const { scripts } = JSON.parse(read('package.json'));
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const mentions = (text, command) => new RegExp(`${escape(command)}(?![\\w:-])`).test(text);

describe('README.md', () => {
  it('cita todos os itens de .env.example', () => {
    const items = [...read('.env.example').matchAll(/^([A-Z_]+)=/gm)].map((match) => match[1]);
    assert.ok(items.length >= 5);
    for (const item of items) assert.ok(mentions(readme, item), item);
  });

  it('cita todos os comandos', () => {
    const names = Object.keys(scripts).filter((name) => /^(env|check|admin):/.test(name));
    assert.ok(names.length >= 11);
    assert.deepEqual(
      names.filter((name) => name.startsWith('admin:')),
      ['admin:create', 'admin:recover'],
    );
    for (const name of [...names, 'install', 'lint', 'test', 'build']) {
      assert.ok(mentions(readme, `pnpm ${name}`), `pnpm ${name}`);
    }
    assert.ok(mentions(readme, 'pnpm run pipeline'), 'pnpm run pipeline');
  });

  it('cita as verificações reais, a limpeza e a troca de senha', () => {
    for (const name of ['test:storage', 'test:browser', 'test:environment', 'verify:real', 'env:clean', 'env:rotate']) {
      assert.ok(scripts[name], name);
      assert.ok(mentions(readme, `pnpm ${name}`), `pnpm ${name}`);
    }
  });

  it('explica a atualização a partir da 001 e a sequência antes do PR', () => {
    assert.match(readme, /^## Atualizar um ambiente da feature 001$/m);
    const before = readme.split('Antes de abrir um PR')[1]?.split(/^## /m)[0] ?? '';
    for (const command of ['run pipeline', 'check:env', 'check:secrets', 'check:retention', 'verify:real']) {
      assert.ok(before.includes(`pnpm ${command}`), command);
    }
  });

  const section = (title) => readme.split(`\n## ${title}\n`)[1]?.split(/^## /m)[0] ?? '';

  it('leva do clone ao primeiro login: quatro segredos e o administrador (FR-024)', () => {
    const start = section('Do clone ao ambiente no ar');
    assert.match(start, /quatro segredos/);
    assert.ok(start.indexOf('pnpm env:up') < start.indexOf('pnpm admin:create'));
    assert.match(start, /Access name/);
  });

  it('explica recuperar o administrador e as contas (FR-024)', () => {
    const accounts = section('Contas e administrador');
    for (const pattern of [/pnpm admin:create/, /pnpm admin:recover/, /provisória/, /desativ/i, /8 horas/, /15 minutos/]) {
      assert.match(accounts, pattern);
    }
  });

  it('explica a atualização a partir da 002 (FR-022, FR-024)', () => {
    const upgrade = section('Atualizar um ambiente da feature 002');
    for (const pattern of [
      /pnpm env:up/,
      /pnpm admin:create/,
      /OPERATOR_SECRET[^.]*ignorado/,
      /não rode `pnpm env:clean`/,
      /Voltar ao código da 002 não é suportado/,
    ]) {
      assert.match(upgrade, pattern);
    }
  });

  it('explica o WhatsApp por conta e a atualização a partir da 003 (FR-017)', () => {
    const accounts = section('Contas e administrador');
    for (const pattern of [/WhatsApp por conta/, /própria\s+conexão/, /encerrada/, /depende de a integração/]) {
      assert.match(accounts, pattern);
    }
    const upgrade = section('Atualizar um ambiente da feature 003');
    for (const pattern of [/pnpm env:up/, /sem novo pareamento/, /não rode `pnpm env:clean`/, /Não é preciso editar o `.env`/]) {
      assert.match(upgrade, pattern);
    }
    assert.ok(!/ainda não têm WhatsApp|são somente dele/.test(readme));
  });

  it('só cita o segredo de operador ao explicar a atualização', () => {
    const upgrade = section('Atualizar um ambiente da feature 002');
    assert.ok(!readme.replace(upgrade, '').includes('OPERATOR_SECRET'));
  });

  it('aponta para os documentos de docs/', () => {
    for (const name of readdirSync(`${root}docs`)) assert.ok(readme.includes(`docs/${name}`), name);
  });
});

describe('nomes de comandos na documentação (research R14)', () => {
  const documents = ['README.md', ...readdirSync(`${root}docs`).map((name) => `docs/${name}`)];

  for (const path of documents) {
    it(`${path} não usa pipeline sem run`, () => {
      assert.doesNotMatch(read(path), /pnpm\s+pipeline/);
    });
  }
});

describe('docs/architecture.md', () => {
  const compose = read('compose.yaml');
  const services = [
    ...compose.split(/^services:$/m)[1].split(/^networks:$/m)[0].matchAll(/^ {2}([\w-]+):$/gm),
  ].map((match) => match[1]);
  const rows = architecture
    .split('\n')
    .filter((line) => line.startsWith('|'))
    .map((line) => line.split('|').slice(1, -1).map((cell) => cell.replaceAll('`', '').trim()));

  it('descreve os cinco serviços do compose', () => {
    assert.deepEqual(services, ['web', 'backend', 'evolution', 'postgres', 'appdb']);
    for (const service of services) {
      assert.ok(rows.some((cells) => cells[0] === service), service);
    }
  });

  it('declara a porta publicada', () => {
    assert.ok(architecture.includes('127.0.0.1:${WEB_PORT:-8080}'));
  });

  for (const link of [
    'navegador → web',
    'web → backend',
    'backend → evolution',
    'backend → appdb',
    'evolution → backend',
    'evolution → postgres',
    'evolution → WhatsApp (externo)',
    'evolution → web.whatsapp.com e GitHub (externo)',
  ]) {
    it(`documenta a comunicação ${link} com finalidade, protocolo e autenticação`, () => {
      const row = rows.find((cells) => cells[0] === link);
      assert.ok(row, link);
      assert.equal(row.length, 4);
      assert.ok(row.every(Boolean));
    });
  }

  it('declara as comunicações proibidas, inclusive as do armazenamento', () => {
    assert.match(architecture, /^## Comunicações proibidas$/m);
    const section = architecture.split(/^## Comunicações proibidas$/m)[1]?.split(/^## /m)[0] ?? '';
    for (const pattern of [
      /web` para[^\n]*appdb/,
      /`backend` para `postgres`/,
      /`evolution` para `appdb`/,
      /hospedeira para[^\n]*appdb/,
    ]) {
      assert.match(section, pattern);
    }
  });

  it('declara redes, volumes, saúde e onde há uso administrativo do armazenamento', () => {
    for (const text of [
      '`storage`',
      '`appdb_data`',
      '/health/ready',
      '165 s',
      '175 s',
      'infra/appdb/provision.sh',
      'infra/appdb/rotate.sh',
      'pnpm check:retention',
    ]) {
      assert.ok(architecture.includes(text), text);
    }
  });
});

describe('docs/organization.md (FR-001)', () => {
  const organization = read('docs/organization.md');
  const rules = [...new Set(read('infra/test/boundaries.test.mjs').match(/\b[BW]\d-[a-z]+\b/g))];
  /** Texto de um roteiro, do título até o próximo. */
  const recipe = (title) =>
    organization.split(/^(?=#{1,3} )/m).find((part) => part.startsWith(`### ${title}\n`)) ?? '';

  it('descreve todas as regras verificadas', () => {
    assert.equal(rules.length, 11);
    for (const rule of rules) assert.ok(organization.includes(`\`${rule}\``), rule);
  });

  const SAFETY = [/proteção de acesso/i, /validação de entrada/i, /códigos? estáve/i, /log sem dados/i];
  for (const [title, required] of [
    ['Nova tela', []],
    ['Nova operação do backend', SAFETY],
    ['Nova mensagem', []],
    ['Nova cor', []],
    ['Novo dado persistido', [...SAFETY, /etapa de evolução/i, /conferência de retenção/i]],
  ]) {
    it(`traz o roteiro: ${title}`, () => {
      const text = recipe(title);
      assert.ok(text.length > 100, title);
      for (const pattern of required) assert.match(text, pattern);
    });
  }
});

describe('docs/whatsapp-pairing.md usa os textos da interface em inglês', () => {
  const guide = read('docs/whatsapp-pairing.md');
  const catalog = Object.fromEntries(
    [...read('apps/web/src/shared/i18n/messages/en.ts').matchAll(/^ {2}'([\w.]+)':\s*'([^']*)',$/gm)].map(
      (match) => [match[1], match[2]],
    ),
  );
  const messages = Object.values(catalog);
  const states = Object.entries(catalog)
    .filter(([key]) => /^(state|session\.state)\./.test(key))
    .map(([, text]) => text);
  /** Tudo o que a interface pode mostrar: mensagens e linhas de estado preenchidas. */
  const shown = new Set(
    [...messages, ...messages.flatMap((text) => states.map((state) => text.replace('{state}', state)))]
      .flatMap((text) => [text, text.replace(/\.$/, '')]),
  );
  // O nome do idioma no seletor não é do catálogo.
  shown.add('English');
  const quoted = [...guide.replace(/```[\s\S]*?```/g, '').matchAll(/"([^"\n]+)"/g)].map((m) => m[1]);

  it('lê o catálogo e encontra rótulos no roteiro', () => {
    assert.ok(messages.length >= 30);
    for (const label of ['Pair', 'Disconnect', 'Sign in', 'Access name']) {
      assert.ok(quoted.includes(label), label);
    }
  });

  it('cada texto entre aspas existe na interface', () => {
    assert.deepEqual(quoted.filter((label) => !shown.has(label)), []);
  });

  it('cita o armazenamento e onde os avisos ficam retidos', () => {
    assert.match(guide, /armazenamento/i);
    assert.ok(guide.includes('`appdb_data`'));
    assert.match(guide, /cinco\s+partes/);
  });
});
