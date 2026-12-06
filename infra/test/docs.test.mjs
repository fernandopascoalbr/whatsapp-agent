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

describe('documentação da 005 (FR-021)', () => {
  const pending = read('docs/validacao-final.md');
  const glossary = read('docs/glossary.md');
  const organization = read('docs/organization.md');
  const pairing = read('docs/whatsapp-pairing.md');
  const decisions = read('docs/decisoes.md');
  const section = (text, title) => text.split(`\n## ${title}\n`)[1]?.split(/^## /m)[0] ?? '';

  it('README: retenção de 30 dias, aceite, selagem, redefinição e atualização a partir da 004', () => {
    const upgrade = section(readme, 'Atualizar um ambiente da feature 004');
    assert.ok(upgrade.length > 100, 'seção de atualização da 004');
    for (const pattern of [/instâncias da 004/, /sem imagem/, /sem grupo/, /novo pareamento/]) {
      assert.match(upgrade, pattern);
    }
    for (const pattern of [/30 dias/, /aceite/i, /selad|sela/i, /redefin/i, /até 180/, /pnpm test:browser/]) {
      assert.match(readme, pattern);
    }
  });

  it('architecture: substitui "não são gravados" pela retenção e declara a selagem e o apagamento', () => {
    assert.ok(!architecture.includes('não são gravados'));
    for (const pattern of [/30 dias/, /selagem|selad/i, /quem chama/i, /apagamento/i, /24 MB/, /com conteúdo/]) {
      assert.match(architecture, pattern);
    }
  });

  it('architecture: declara o que check:retention NÃO prova', () => {
    const limit = architecture.split(/^## /m).find((part) => /não prova/i.test(part)) ?? '';
    assert.ok(limit.length > 100, 'seção "não prova"');
    for (const pattern of [/check:retention/, /resíduo físico/i, /evolution_instances/, /env:clean/, /celular/i, /WhatsApp/]) {
      assert.match(limit, pattern);
    }
  });

  it('organization: área inbox e regra do SQL de conteúdo', () => {
    assert.match(organization, /`inbox`/);
    assert.match(organization, /SQL/);
    assert.match(organization, /conteúdo/);
  });

  it('glossary: caixa de entrada, selar, coleta, aceite, retenção e chave de envio', () => {
    for (const pattern of [/Caixa de entrada/, /selar/, /coleta/, /aceite/, /retenção/, /chave de envio/]) {
      assert.match(glossary, pattern);
    }
  });

  it('whatsapp-pairing: aceite no pareamento, limite das instâncias da 004 e roteiro com mensagens reais', () => {
    for (const pattern of [/aceite/i, /004/, /imagens/, /grupos/, /mensagens reais/]) {
      assert.match(pairing, pattern);
    }
  });

  it('validacao-final: pendências humanas da 005 sem marcar', () => {
    const items = pending.split(/^(?=- \[)/m).filter((block) => /^- \[[ xX]\] 005 /.test(block));
    assert.ok(items.length >= 6, String(items.length));
    assert.ok(items.every((block) => block.startsWith('- [ ] ')));
    for (const pattern of [/LGPD/, /base legal/, /resíduo físico/, /evolution_instances/, /grupos/, /limpeza|env:clean/, /receber e responder/, /en\/es/]) {
      assert.ok(items.some((block) => pattern.test(block)), String(pattern));
    }
  });

  it('decisoes: registra as decisões da implementação e a lista do plan', () => {
    for (const term of [
      'contador',
      'bytea',
      'cabeçalho',
      '24 MB',
      'base64',
      'findGroupInfos',
      'chave',
      'em memória',
      '60 s',
      'unconfirmed',
    ]) {
      assert.ok(decisions.includes(term), term);
    }
  });
});

describe('documentação da 006 (FR-020)', () => {
  const architecture = read('docs/architecture.md');
  const glossary = read('docs/glossary.md');
  const decisions = read('docs/decisoes.md');
  const pending = read('docs/validacao-final.md');
  const roadmap = read('docs/roadmap.md');
  const contract = read('specs/006-ai-agent/contracts/http-api.md');
  const section = (text, title) => text.split(`\n## ${title}\n`)[1]?.split(/^## /m)[0] ?? '';

  it('README: tela do agente, AI_TOKEN_KEY, dados enviados, tetos e limites declarados', () => {
    const agent = section(readme, 'Agente de IA');
    assert.ok(agent.length > 100, 'seção "Agente de IA"');
    for (const pattern of [
      /AI_TOKEN_KEY/,
      /openssl rand -hex 32/,
      /Anthropic/,
      /OpenAI/,
      /pnpm env:rotate/,
      /AI_KEY_MISSING/,
      /4\.000/,
      /20 mensagens/,
      /6 respostas/,
      /30 por conexão/,
      /simulador/,
      /007/,
      /RAG/,
    ]) {
      assert.match(agent, pattern);
    }
  });

  it('architecture: comunicação com o provedor, origem agent, três checagens e agendamento', () => {
    const ai = section(architecture, 'Agente de IA');
    assert.ok(ai.length > 100, 'seção "Agente de IA"');
    for (const pattern of [/api\.anthropic\.com/, /api\.openai\.com/, /beginCall/, /finishCall/, /beginDispatch/, /rule_version/, /30 s/, /agent_run/, /AI_TOKEN_KEY/]) {
      assert.match(architecture + ai, pattern);
    }
    assert.match(architecture, /provedor de IA/);
  });

  it('glossary: agente, gatilho, rascunho, contato manual, janela e marco de ativação', () => {
    for (const pattern of [/Agente de IA/, /Pendentes/, /Registro/, /resposta manual/, /Pending/, /Log/, /gatilho/, /janela/, /marco de ativação/]) {
      assert.match(glossary, pattern);
    }
  });

  it('roadmap: 006 concluída', () => {
    assert.match(roadmap, /\| 006-ai-agent \|[^\n]*\| concluída \|/);
  });

  it('decisoes: registra as decisões do plan e da documentação', () => {
    for (const term of ['AI_TOKEN_KEY', 'rule_version', 'agent_run', 'marca', 'contactId', 'FR-021']) {
      assert.ok(decisions.includes(term), term);
    }
  });

  it('contrato: contactId nas conversas individuais é aditivo', () => {
    assert.match(contract, /contactId/);
    assert.match(contract, /aditivo/);
  });

  it('validacao-final: pendências humanas da 006 sem marcar', () => {
    const items = pending.split(/^(?=- \[)/m).filter((block) => /^- \[[ xX]\] 006 /.test(block));
    assert.ok(items.length >= 5, String(items.length));
    assert.ok(items.every((block) => block.startsWith('- [ ] ')));
    for (const pattern of [/token real/, /número real/, /AI_TOKEN_KEY/, /en e es|inglês e espanhol/, /LGPD/]) {
      assert.ok(items.some((block) => pattern.test(block)), String(pattern));
    }
  });
});
