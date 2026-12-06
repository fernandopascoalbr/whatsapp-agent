// Agente de IA no ambiente completo, com a Evolution real e um provedor simulado (006): token válido e
// recusado, cifra comprovada no banco, rascunho aprovado, automático, grupo, manual, fora da janela e erros
// forçados do provedor, sempre com contagem de chamadas ao simulado e varredura de logs (SC-001, SC-002,
// SC-004, SC-007). Nenhum QR code é lido, nenhum aparelho é pareado e nenhum provedor real é alcançado.
import { randomBytes } from 'node:crypto';
import {
  AGENT_OVERRIDE,
  api,
  commonAccount,
  createAdministrator,
  env,
  expect,
  expectCheck,
  expectCleanLogs,
  expectEqual,
  inboxContent,
  login,
  messageData,
  query,
  sendMessage,
  sentinels,
  simulator,
  sleep,
  waitFor,
} from './common.mjs';

const VERSION = 1;
const DAY = Array.from({ length: 7 }, () => [{ start: 0, end: 1440 }]);
const NO_DAY = Array.from({ length: 7 }, () => []);
const FINAL = ['sent', 'failed', 'ignored', 'cancelled', 'expired'];

let counter = 0;
const nextId = () => `AG-${Date.now().toString(36)}-${(counter += 1)}`;

export default async function scenario(context) {
  context.env.COMPOSE_FILE = AGENT_OVERRIDE;
  await env(context, 'up');
  await createAdministrator(context);
  const owner = await login(context);
  const account = { ...(await commonAccount(context, 'agente', owner)) };
  account.cookie = await login(context, account);
  const call = (method, path, body) =>
    api(context, method, path, { cookie: account.cookie, account: account.name, ...(body && { body }) });

  const pairing = await call('POST', '/api/whatsapp/session/pairing', { inboxVersion: VERSION });
  expect(pairing.status === 200, `pareamento: ${pairing.status}`);
  const link = await query(
    context,
    `SELECT c.link_name FROM connection c JOIN account a ON a.id = c.account_id WHERE a.name = '${account.name}'`,
  );

  const token = `sk-sent-${randomBytes(12).toString('hex')}`;
  const prompt = `SENT-PROMPT-${randomBytes(5).toString('hex').toUpperCase()}`;
  context.sensitive.add(token);
  context.sensitive.add(prompt);
  const people = Array.from({ length: 9 }, () => sentinels(context));
  const used = [];
  await simulator(context, 'POST', '/__needles', { values: [token, prompt, people[0].text] });

  const stats = () => simulator(context, 'GET', '/__stats');
  const configure = async (changes) => {
    const saved = await call('PUT', '/api/agent', {
      enabled: true,
      provider: 'anthropic',
      mode: 'approval',
      prompt,
      timezone: 'UTC',
      windows: DAY,
      ...changes,
    });
    expect(saved.status === 204, `configuração: ${saved.status} ${saved.body?.error?.code}`);
  };
  /** Mensagem de um contato; devolve a conversa, achada pelo texto único. */
  const receive = async (person, { group = false } = {}) => {
    const data = group
      ? messageData({ id: nextId(), group: person.groupId, participant: person.number, name: person.group, text: person.text })
      : messageData({ id: nextId(), number: person.number, name: person.name, text: person.text });
    expectEqual(await sendMessage(context, link, data), 200, 'aviso de mensagem');
    const found = (await inboxContent(context, account)).find((item) =>
      item.messages.some((message) => message.text === person.text),
    );
    expect(found, 'a mensagem não foi guardada');
    used.push(found.id);
    return found;
  };
  const runOf = async (conversationId) => {
    const runs = await call('GET', '/api/agent/runs?limit=50');
    expect(runs.status === 200, `execuções: ${runs.status}`);
    return runs.body.items.find((item) => item.conversationId === conversationId);
  };
  const settled = (conversation, states = FINAL) =>
    waitFor(
      'execução concluída',
      async () => states.includes((await runOf(conversation.id))?.state),
      90_000,
      1000,
    ).then(() => runOf(conversation.id));

  // Token recusado e provedor fora: nada é gravado; token válido: gravado, mascarado e cifrado.
  let credentials = (await call('GET', '/api/agent/credentials')).body;
  expect(credentials.available === true && credentials.items.length === 0, 'credenciais iniciais');
  const rejected = await call('PUT', '/api/agent/credentials/anthropic', { token: `rejected-${token}` });
  expectEqual([rejected.status, rejected.body?.error?.code], [422, 'AI_TOKEN_REJECTED'], 'token recusado');
  await simulator(context, 'POST', '/__mode', { mode: 'unavailable' });
  const down = await call('PUT', '/api/agent/credentials/anthropic', { token });
  expectEqual([down.status, down.body?.error?.code], [502, 'AI_PROVIDER_UNAVAILABLE'], 'provedor fora');
  await simulator(context, 'POST', '/__mode', { mode: 'ok' });
  expectEqual((await call('GET', '/api/agent/credentials')).body.items.length, 0, 'nada gravado nos erros');
  const saved = await call('PUT', '/api/agent/credentials/anthropic', { token });
  expect(saved.status === 204, `token válido: ${saved.status}`);
  credentials = (await call('GET', '/api/agent/credentials')).body;
  expectEqual(credentials.items.map((item) => [item.provider, item.state]), [['anthropic', 'ok']], 'token salvo');
  expect(!JSON.stringify(credentials).includes(token), 'a resposta devolveu o token');

  // Cifra comprovada no banco real: a sentinela não está em nenhuma coluna de nenhuma tabela.
  const needles = [token, Buffer.from(token).toString('hex'), Buffer.from(token).toString('base64')];
  const tables = (await query(context, "SELECT tablename FROM pg_tables WHERE schemaname = 'public'")).split('\n');
  for (const table of tables.filter(Boolean)) {
    for (const needle of needles) {
      const count = await query(context, `SELECT count(*) FROM "${table}" t WHERE t::text ILIKE '%${needle}%'`);
      expectEqual(count, '0', `sentinela do token na tabela ${table}`);
    }
  }
  expectEqual(await query(context, 'SELECT count(*) FROM ai_credential'), '1', 'credencial guardada');
  expect(
    Number(await query(context, 'SELECT octet_length(secret) FROM ai_credential')) > token.length,
    'o segredo guardado não parece cifrado (sem nonce e etiqueta)',
  );
  context.log('token validado, mascarado e cifrado; nenhuma coluna o contém');

  // Aceite e ligação em modo de aprovação.
  const overview = (await call('GET', '/api/agent')).body;
  expect(overview.enabled === false && overview.accepted === false, 'o agente nasce desligado e sem aceite');
  const accepted = await call('POST', '/api/agent/accept', { version: overview.noticeVersion });
  expect(accepted.status === 204, `aceite do agente: ${accepted.status}`);
  await configure({ mode: 'approval' });

  // Aprovação: rascunho com texto do simulado; nada enviado sem aprovar; aprovar não chama o provedor.
  const first = await receive(people[0]);
  const draftRun = await settled(first, ['draft', ...FINAL]);
  expectEqual(draftRun.state, 'draft', 'estado da execução em aprovação');
  const drafts = (await call('GET', '/api/agent/drafts')).body.items;
  expectEqual(drafts.length, 1, 'rascunhos');
  expect(drafts[0].text.startsWith('RESPOSTA-SIMULADA-'), 'texto do rascunho');
  let seen = await stats();
  expectEqual(seen.complete, 1, 'chamadas ao provedor com o primeiro gatilho');
  expect(seen.matches[prompt] === 1 && seen.matches[people[0].text] === 1, 'prompt e texto chegaram ao provedor');
  const approved = await call('POST', `/api/agent/drafts/${drafts[0].id}/approve`, {});
  // A instância não está conectada: a plataforma recusa ou o envio falha por causa estável, uma só vez.
  const refused = approved.status === 409 && ['SESSION_NOT_CONNECTED', 'DRAFT_NOT_AVAILABLE'].includes(approved.body?.error?.code);
  expect(approved.status === 200 || refused, `aprovação: ${approved.status} ${approved.body?.error?.code}`);
  expectEqual((await stats()).complete, 1, 'a aprovação não chama o provedor');

  // Automático: a resposta sai sem rascunho.
  await configure({ mode: 'automatic' });
  const second = await receive(people[1]);
  const autoRun = await settled(second);
  expect(['sent', 'failed'].includes(autoRun.state) && autoRun.mode === 'automatic', `automático: ${autoRun.state}`);
  expectEqual((await call('GET', '/api/agent/drafts')).body.items.length, 0, 'automático não deixa rascunho');
  expectEqual((await stats()).complete, 2, 'chamadas depois do automático');

  // Grupo, contato manual (marcado dentro dos 10 s de espera) e fora da janela: nenhuma chamada.
  await receive(people[2], { group: true });
  const manual = await receive(people[3]);
  expect(manual.contactId, 'a conversa individual não informa o contato');
  const marked = await call('PUT', `/api/inbox/contacts/${manual.contactId}/manual`);
  expect(marked.status === 204, `marcar manual: ${marked.status}`);
  await configure({ mode: 'automatic', windows: NO_DAY });
  await receive(people[4]);
  await sleep(16_000);
  expectEqual((await stats()).complete, 2, 'grupo, manual e fora da janela chamaram o provedor');
  context.log('grupo, resposta manual e fora da janela: nenhuma chamada ao provedor');
  await configure({ mode: 'automatic', windows: DAY });

  // Erros forçados do provedor: cada um vira estado e motivo estáveis, sem texto; a pausa é retomável.
  const resumeIfPaused = async () => {
    const view = (await call('GET', '/api/agent')).body;
    if (!view.pausedReason) return undefined;
    const resumed = await call('POST', '/api/agent/resume');
    expect(resumed.status === 204, `retomada: ${resumed.status} ${resumed.body?.error?.code}`);
    return view.pausedReason;
  };
  const reasons = {};
  for (const [index, mode] of ['quota', 'invalid', 'timeout', 'auth'].entries()) {
    await simulator(context, 'POST', '/__mode', { mode });
    const conversation = await receive(people[5 + index]);
    const run = await settled(conversation);
    expectEqual(run.state, 'failed', `execução com erro ${mode}`);
    reasons[mode] = [run.reason, await resumeIfPaused()];
  }
  expectEqual(reasons.auth[0], 'auth', 'motivo do erro de autenticação');
  expectEqual(reasons.auth[1], 'auth', 'o erro de autenticação pausa o agente');
  expectEqual(reasons.quota[0], 'quota', 'motivo de cota');
  expectEqual(reasons.timeout[0], 'timeout', 'motivo de prazo');
  expectEqual(reasons.invalid[0], 'invalid_response', 'motivo de resposta inválida');
  await simulator(context, 'POST', '/__mode', { mode: 'ok' });
  const runs = JSON.stringify((await call('GET', '/api/agent/runs?limit=50')).body);
  expect(!runs.includes(prompt) && !people.some((p) => runs.includes(p.text)), 'execuções expõem texto');
  context.log(`erros forçados do provedor: ${JSON.stringify(reasons)}`);

  // Depois de tudo: ambiente de pé, varredura de logs e verificações de repositório.
  const final = await call('PUT', '/api/agent/credentials/anthropic', { token });
  expect(final.status === 204, `token depois dos erros: ${final.status}`);
  // O compose de produção é conferido sem o serviço simulado, que só existe nos testes.
  const override = context.env.COMPOSE_FILE;
  delete context.env.COMPOSE_FILE;
  await expectCheck(context, 'env');
  context.env.COMPOSE_FILE = override;
  await expectCheck(context, 'secrets');
  await expectCheck(context, 'retention');
  await expectCleanLogs(context, token, prompt);
}
