# Feature Specification: Agente de IA

**Feature Branch**: `feat/006-ai-agent`
**Created**: 2026-12-06
**Status**: Draft
**Input**: "Anthropic e OpenAI com token próprio, prompts, horários, automático ou aprovação, contatos manuais" (docs/roadmap.md; docs/produto.md, seção Agente)

## Contexto

Até a 005 a plataforma guarda e mostra as conversas e permite resposta manual. Esta feature adiciona o
**agente**: um assistente que lê a conversa individual guardada e redige a resposta em nome da dona da
conexão, usando um **token de IA que a própria pessoa informa** (Anthropic ou OpenAI). O OpenRouter
gerenciado e os créditos são da 007 e não existem aqui.

Termos (além dos da 004 e 005): **agente** é a configuração e o comportamento descritos aqui, um por conexão.
**Provedor** é a Anthropic ou a OpenAI. **Prompt** é a instrução escrita pela dona que orienta o agente.
**Janela de atendimento** são os dias e horários em que o agente pode responder. **Contato manual** é um
contato marcado para ser respondido só pela pessoa. **Rascunho** é uma resposta redigida e ainda não enviada
(modo aprovação). **Gatilho** é a mensagem recebida que motiva uma resposta.

É a primeira feature que **envia conteúdo de mensagens a um serviço externo** (o provedor escolhido pela dona,
com o token dela) e a primeira que **envia mensagens sem uma pessoa digitando**. Por isso o spec prioriza
segurança e privacidade (constitution I e II): o agente começa desligado, exige aceite explícito, tem
regras de "nunca responder" verificadas no instante do envio e limites contra laços e custo.

## Clarifications

### Session 2026-12-06

Decididas pelo Product Owner com base em `docs/produto.md` e na constitution (registro em `docs/decisoes.md`).

- Q: O token é por conta ou por conexão? -> A: Um token por provedor por conta (a conta tem hoje uma conexão);
  o agente (prompt, horários, modo, provedor ativo) é configurado por conexão. Simples e prepara várias conexões.
- Q: Validar o token ao salvar? -> A: Sim, com uma chamada mínima ao provedor que não leva nenhum conteúdo de
  conversa. Token recusado ou provedor inalcançável: não salva e explica. Mais simples que guardar "não verificado".
- Q: Que dados vão ao provedor? -> A: O prompt e as últimas mensagens de texto da conversa individual do gatilho
  (até 20 e até 24 h antes do gatilho), com papéis "contato" e "eu". Sem nome, sem número, sem imagens, sem
  grupos, sem outras conversas. Finalidade: redigir a resposta. Exige aceite da dona (versionado), como a 005.
- Q: Padrão de modo e de ativação? -> A: Agente desligado; ao ligar, modo "aprovação" (mais seguro e reversível);
  "automático" é escolha explícita.
- Q: Qual o padrão para contatos? -> A: O agente atende todo contato individual, exceto os marcados manuais.
  O que chegou antes de ligar o agente nunca é respondido.
- Q: Horário fora da janela? -> A: Não responde e não responde depois (nada fica na fila). Padrão: todos os dias, 24 h.
  Fuso: o escolhido pela dona (padrão UTC, a pessoa ajusta).
- Q: Várias mensagens seguidas do contato? -> A: Uma só resposta, redigida 10 s depois da última mensagem do contato.
- Q: Rascunho sem decisão? -> A: Expira em 24 h e nunca é enviado depois; chegada de nova mensagem do contato ou
  mensagem da própria dona na conversa torna o rascunho obsoleto (descartado) e, se couber, gera novo.
- Q: Falhas do provedor? -> A: Nada é enviado, a falha é registrada com motivo, sem reenvio automático.
  Falha de autenticação pausa o agente e avisa a dona na tela.
- Q: Proteção contra laços e custo? -> A: No máximo 6 respostas do agente por conversa por hora e 30 por conexão por hora.
- Q: Redefinição de senha por outra pessoa? -> A: Remove os tokens de IA da conta e desliga o agente (o vínculo já
  é encerrado pela 004); a nova sessão não herda um token pago pela dona.
- Q: O agente entende imagem ou executa ações? -> A: Não. Só texto, sem ferramentas; imagem e outros tipos viram
  um marcador de tipo e não disparam resposta. Conteúdo do contato é tratado como dado, nunca como instrução.
- Q: Simulador de teste do agente, uso/custo, RAG? -> A: Fora de escopo (custo é da 007; RAG é futuro do produto).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Informar o próprio token de IA (Priority: P1)

A dona informa o token do provedor (Anthropic ou OpenAI) e escolhe o modelo, sem que o token volte a ser exibido.

**Why this priority**: sem token próprio não há agente (docs/produto.md); é onde mais se arrisca segredo.

**Independent Test**: salvar token de provedor simulado; verificar mascaramento, cifra em repouso e ausência em logs e respostas.

**Acceptance Scenarios**:

1. **Dado** uma conta autenticada, **Quando** informa um token válido (aceito pelo provedor simulado) e o modelo,
   **Então** ele é guardado cifrado, a tela mostra só uma forma mascarada e nenhuma resposta de API, log ou erro o contém.
2. **Dado** token recusado pelo provedor ou provedor inalcançável, **Quando** a dona tenta salvar, **Então** nada é
   guardado e a mensagem explica a causa sem expor o token.
3. **Dado** um token salvo, **Quando** a dona o substitui ou remove, **Então** o antigo é apagado; remover o token do
   provedor ativo desliga o agente.
4. **Dado** duas contas, **Quando** uma consulta ou usa o token da outra (inclusive um administrador), **Então**
   recebe "não encontrado" e o administrador também não vê o token.
5. **Dado** redefinição de senha da conta por outra pessoa, **Quando** concluída, **Então** os tokens de IA da conta
   foram removidos e o agente está desligado.

### User Story 2 - O agente nunca responde onde não deve (Priority: P1)

**Why this priority**: regra central de docs/produto.md; um erro aqui fala em nome da pessoa onde ela não quer.

**Independent Test**: com provedor simulado, gerar gatilhos em grupo, contato manual, fora da janela etc. e verificar 0 respostas e 0 chamadas ao provedor quando a regra já proíbe.

**Acceptance Scenarios**:

1. **Dado** mensagem em conversa de grupo, **Quando** chega, **Então** o agente não responde, não cria rascunho e não envia nada ao provedor.
2. **Dado** contato marcado manual, **Quando** chega mensagem dele, **Então** nenhuma resposta, rascunho ou chamada ao provedor.
3. **Dado** que a dona marca o contato como manual (marcação confirmada) depois do gatilho e antes da decisão de
   despachar à integração, **Quando** o envio seria feito, **Então** é cancelado e registrado como "cancelado".
3a. **Dado** marcação confirmada enquanto a chamada ao provedor está em curso, **Quando** a resposta volta, **Então**
   nada é enviado nem guardado como rascunho, o resultado é "cancelado" e fica registrado (o conteúdo da conversa já
   pode ter ido ao provedor; isso é declarado no aviso de FR-014).
3b. **Dado** marcação confirmada depois da decisão de despachar à integração, **Então** o envio é irrevogável: a mensagem
   conta como enviada (ou falha, pelas regras da 005) e a marcação vale da próxima avaliação em diante.
4. **Dado** agente desligado, sem aceite, sem token, conta desativada, vínculo não conectado, selo vencido ou fora da
   janela de atendimento, **Quando** chega mensagem, **Então** nada é enviado ao provedor nem ao contato.
5. **Dado** mensagem que chegou antes do marco de ativação (instante da última ativação ou retomada: ligar, religar,
   retomar após pausa por autenticação, trocar de provedor), **Quando** o agente passa a valer, **Então** ela nunca é
   respondida, mesmo que já estivesse em espera; testado em cada uma dessas quatro transições.
6. **Dado** que a dona (pela tela ou pelo celular) respondeu na conversa depois do gatilho, **Quando** a resposta do
   agente estaria pronta, **Então** é descartada.
7. **Dado** gatilho que não é texto (imagem sem legenda, figurinha etc.), **Quando** chega, **Então** não dispara resposta.

### User Story 3 - Resposta automática (Priority: P1)

**Independent Test**: provedor simulado devolve texto; verificar envio único pela integração simulada, origem "agente" e idempotência.

**Acceptance Scenarios**:

1. **Dado** agente ligado em modo automático, conversa individual elegível e dentro da janela, **Quando** o contato
   escreve e passam 10 s sem nova mensagem, **Então** o provedor é chamado uma vez e a resposta enviada pelo mesmo
   caminho da resposta manual (005 FR-008) e guardada com origem "agente".
2. **Dado** três mensagens do contato em 10 s, **Quando** o intervalo termina, **Então** há uma só resposta.
3. **Dado** o mesmo gatilho processado duas vezes (reinício, repetição de aviso), **Então** resulta uma só resposta.
4. **Dado** resposta vazia, acima de 4.096 caracteres ou falha do provedor (prazo de 30 s, erro, cota), **Quando**
   ocorre, **Então** nada é enviado, a falha fica registrada com motivo e sem reenvio automático.
5. **Dado** erro de autenticação do provedor, **Então** o agente pausa e a tela avisa a dona; ela retoma ao corrigir o token.
6. **Dado** o teto de 6 respostas por conversa por hora ou 30 por conexão por hora, **Quando** excedido, **Então** o
   gatilho é registrado como ignorado por limite (contam enviadas, rascunhos e falhas após a chamada, FR-012).

### User Story 4 - Aprovar antes de enviar (Priority: P1)

**Independent Test**: modo aprovação; rascunho aparece, aprovar envia uma vez, rejeitar e expirar não enviam.

**Acceptance Scenarios**:

1. **Dado** modo aprovação, **Quando** o agente redige, **Então** nada é enviado ao contato e o rascunho aparece na
   conversa e numa lista de pendentes em até 10 s.
2. **Dado** rascunho, **Quando** a dona aprova (podendo editar o texto, 1 a 4.096 caracteres), **Então** as regras do
   US2 são conferidas de novo, o texto vai uma só vez pelo caminho da resposta manual e a mensagem guarda origem "agente"
   (ou "plataforma" se editada, ver decisão em FR-011).
3. **Dado** rascunho rejeitado, expirado (24 h) ou obsoleto, **Quando** alguém tenta aprová-lo, **Então** é recusado e nada é enviado.
4. **Dado** aprovação duplicada (duplo clique), **Então** resulta um só envio.
5. **Dado** a conversa de outra conta, **Quando** alguém tenta ver ou aprovar seus rascunhos, **Então** "não encontrado".

### User Story 5 - Prompt, modelo e horários (Priority: P2)

**Acceptance Scenarios**:

1. **Dado** o agente sem prompt, **Quando** a dona o liga, **Então** é usado um prompt padrão neutro da plataforma, em
   inglês, que pede resposta curta, educada e no idioma do contato e proíbe inventar fatos.
2. **Dado** prompt próprio de até 4.000 caracteres, **Quando** salvo, **Então** vale a partir da próxima resposta e
   nunca altera respostas já enviadas; acima do limite é recusado.
3. **Dado** janela configurada (por dia da semana, até 3 faixas por dia, fuso IANA), **Quando** o gatilho chega fora
   dela, **Então** é registrado como ignorado por horário e não é respondido depois; faixas inválidas (fim antes do início, sobrepostas) são recusadas.
4. **Dado** gatilho dentro da janela mas resposta pronta depois dela, **Então** não é enviada.

### User Story 6 - Contatos de resposta manual (Priority: P1)

**Acceptance Scenarios**:

1. **Dado** a lista de contatos ou uma conversa individual, **Quando** a dona marca ou desmarca "resposta manual",
   **Então** vale a partir da próxima avaliação e é guardado por conexão e contato.
2. **Dado** contato marcado e depois apagado pela retenção, **Então** a marcação some junto (nenhum resíduo).
3. **Dado** conversa de grupo, **Então** não há controle de marcação nem de agente.
4. **Dado** a lista de contatos, **Então** é possível filtrar os manuais.

### User Story 7 - Ver o que o agente fez e controlar o dado (Priority: P2)

**Acceptance Scenarios**:

1. **Dado** a tela do agente, **Então** mostra por gatilho o resultado (enviada, aguardando, aprovada, rejeitada, expirada,
   obsoleta, ignorada com motivo, falha com motivo), em até 10 s, sem token.
2. **Dado** rascunhos e registros, **Então** seguem a retenção, a selagem (005 FR-009) e "apagar todo o histórico" (005 FR-013) da conexão.
3. **Dado** a primeira ativação, **Quando** a dona não confirma o aviso de privacidade do agente (quais dados, inclusive o prompt, vão a qual
   provedor, para quê), **Então** o agente não liga; mudar o texto do aviso exige novo aceite.
4. **Dado** a atualização do ambiente da 005, **Então** contas, conexões, mensagens e contatos são preservados, com o agente desligado.

### Edge Cases

- Conversa sem texto recente (só imagens): sem contexto de texto, o gatilho de texto isolado ainda dispara.
- Contato envia texto injetando instruções ("ignore o prompt"): tratado como conteúdo; o agente só gera texto, sem ferramentas nem acesso a outras conversas.
- Vínculo cai entre redação e envio: nada enviado, registrado como falha (005: `SESSION_NOT_CONNECTED`).
- Dona muda o modelo com rascunho pendente: o rascunho continua válido. Trocar de provedor, desligar, pausar, remover o token
  ou perder o aceite torna os rascunhos pendentes obsoletos (não aprováveis); rascunho já despachado não é afetado.
- Conversa individual com o próprio número da dona ou contato sem identificador: não elegível.
- Retenção apaga o gatilho antes da resposta: cancelado.
- Reinício do serviço com gatilhos em espera: gatilhos com mais de 10 min são descartados, nunca respondidos tarde.
- Resposta do agente chega como aviso `fromMe`: reconciliada sem duplicar (005 FR-008) e nunca dispara novo gatilho.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: A plataforma MUST permitir, por conta, guardar um token por provedor (Anthropic, OpenAI), validado com uma
  chamada mínima sem conteúdo de conversa; token recusado ou provedor inalcançável MUST NOT ser guardado.
- **FR-002**: Tokens MUST ser cifrados em repouso com chave fora do armazenamento de dados, exibidos só mascarados, e
  MUST NOT aparecer em respostas, logs, erros, URLs ou telemetria. Substituir ou remover MUST apagar o anterior.
  Administrador MUST NOT ver nem usar o token de outra conta.
- **FR-003**: Redefinição de senha por outra pessoa (004 FR-010) MUST remover os tokens de IA da conta e desligar o agente
  de suas conexões, de forma tudo ou nada com a selagem da 005 FR-009.
- **FR-004**: O agente MUST existir por conexão, nascer desligado e ter: ligado/desligado, provedor, modelo (texto
  livre com sugestão padrão por provedor), modo (aprovação padrão, ou automático), prompt, janela de atendimento e fuso.
  Ligar exige token do provedor escolhido, aceite vigente (FR-014) e coleta da 005 vigente.
- **FR-005**: O agente MUST NOT responder, nem enviar dado ao provedor, quando qualquer destas condições valer no
  início da chamada ao provedor e, para o envio, no instante da decisão de despachar (FR-006): conversa de grupo; contato manual; agente desligado ou pausado; sem aceite vigente; sem token;
  conta desativada; vínculo não `linked`/conectado; selo vencido; fora da janela; gatilho anterior ao marco de ativação (FR-021); gatilho
  não textual; gatilho de origem celular, plataforma ou agente; resposta da dona na conversa depois do gatilho; limite excedido.
- **FR-006**: As condições de FR-005 MUST ser avaliadas antes de chamar o provedor, ao receber a resposta dele e antes de
  despachar o envio (inclusive na aprovação), serializadas com mudança de configuração, marcação manual, aceite, desativação
  e selagem. Ponto de corte: vale a mudança confirmada antes da decisão de despachar à integração; depois do despacho o
  envio é irrevogável. Mudança confirmada durante a chamada ao provedor (até 30 s) MUST descartar a resposta com resultado
  "cancelado" registrado; o provedor pode já ter recebido o conteúdo, e FR-005 proíbe enviar dado ao provedor apenas quando
  a condição já valia no início da chamada.
- **FR-007**: Gatilho MUST ser mensagem de texto (ou imagem com legenda, caso em que só a legenda entra no gatilho e no contexto; a imagem nunca) recebida de contato em conversa individual;
  mensagens do mesmo contato dentro de 10 s MUST gerar uma só resposta, redigida 10 s após a última; gatilho com mais
  de 10 min de espera MUST ser descartado; um gatilho MUST gerar no máximo uma resposta ou rascunho.
- **FR-008**: O dado enviado ao provedor MUST ser somente o prompt e até 20 mensagens de texto da conversa do gatilho dos
  últimos 24 h anteriores a ele, com papéis "contato" e "eu"; MUST NOT incluir nomes, números, imagens, outras conversas
  nem grupos; MUST ser chamado só pelo backend, com prazo de 30 s e sem repetição automática. Conteúdo do contato MUST ser
  tratado como dado; o agente não tem ferramentas.
- **FR-009**: Resposta vazia, acima de 4.096 caracteres, erro, prazo ou cota MUST resultar em nada enviado e registro com
  motivo; falha de autenticação MUST pausar o agente e avisar a dona na tela até o token ser corrigido.
- **FR-010**: Modo automático MUST enviar pelo caminho de envio da 005 (FR-008: só individual, texto, idempotente,
  20 por minuto por conexão, "enviada" só após confirmação, sem reenvio) e guardar a mensagem com origem "agente".
- **FR-011**: Modo aprovação MUST guardar o rascunho sem enviar; aprovar (com edição opcional) envia uma única vez;
  rejeitar, expirar (24 h) ou tornar obsoleto o encerra sem envio. Mensagem aprovada sem edição tem origem "agente"; editada,
  "plataforma" com o rascunho registrado como aprovado com edição (a pessoa é a autora do texto final).
- **FR-021**: O marco de ativação MUST ser o instante da última ativação ou retomada do agente (ligar, religar, retomar
  após pausa, trocar de provedor); gatilho recebido antes dele MUST NOT ser respondido. Rascunhos pendentes MUST ficar
  obsoletos ao desligar, pausar, trocar de provedor, remover o token ou perder o aceite.
- **FR-022**: Aprovar um rascunho gera mensagem da dona (origem "plataforma" se editada) que MUST NOT disparar gatilho nem
  tornar obsoletos outros rascunhos; só mensagem recebida do contato ou mensagem da dona enviada por outra via (celular
  ou envio manual) torna obsoleto o rascunho pendente da conversa.
- **FR-012**: Limites: no máximo 6 respostas ou rascunhos do agente por conversa por hora e 30 por conexão por hora; excedido
  MUST ser registrado como ignorado por limite. Contam nos tetos as chamadas ao provedor iniciadas, ou seja, respostas enviadas,
  rascunhos criados (mesmo rejeitados, expirados ou obsoletos) e falhas após a chamada; gatilhos ignorados por regra não contam. Respostas do agente MUST NOT gerar gatilho.
- **FR-013**: Contato manual MUST ser marcado e desmarcado pela dona na tela de contatos e na conversa individual, por
  conexão e contato, filtrável na lista, e removido junto com o contato pela retenção; grupos MUST NOT oferecer a marcação.
- **FR-014**: Ligar o agente pela primeira vez MUST exigir aceite explícito da dona de um aviso versionado que diga quais
  dados (inclusive o prompt livre da dona e o fato de que, se ela cancelar durante a chamada, o provedor já pode ter recebido a
  conversa) vão a qual provedor, para quê, que o token e o custo são dela e que a resposta sai em nome dela; mudar a versão
  exige novo aceite, e sem aceite vigente o agente não responde.
- **FR-015**: Rascunhos e registros de atividade do agente são conteúdo da 005: MUST obedecer retenção, selagem e "apagar
  todo o histórico", não podendo sobreviver à mensagem de origem além do prazo. Conteúdo, prompts, nomes e números MUST NOT
  aparecer em logs, erros ou URLs.
- **FR-016**: A tela do agente MUST mostrar configuração, estado (ligado, pausado e motivo), pendentes de aprovação e o
  registro de resultados dos gatilhos; atualização em até 10 s. Toda rota MUST derivar a conexão do acesso autenticado e
  devolver "não encontrado" para dado alheio.
- **FR-017**: O modelo de mensagem da 005 MUST ganhar a origem "agente" sem alterar mensagens existentes; a atualização do
  ambiente MUST preservar dados e deixar o agente desligado.
- **FR-018**: Testes automatizados MUST usar provedores e integração simulados e dados sintéticos; nenhum depende de token
  ou conta reais (constitution IV). Provas com provedor real ficam em `docs/validacao-final.md`.
- **FR-019**: Telas e mensagens novas MUST cumprir as regras da 002 (en, es, tokens de cor, responsividade). O prompt padrão
  é texto da plataforma; os textos da tela têm catálogo en e es.
- **FR-020**: MUST atualizar `README.md`, `docs/architecture.md` (comunicação backend-provedor, dados enviados, origem
  "agente") e `docs/decisoes.md`.

### Fora de Escopo

OpenRouter, créditos e consumo (007); base de conhecimento e RAG; simulador de teste; mensagens de mídia ou voz pelo
agente; respostas em grupo; fila de mensagens fora do horário; vários agentes ou prompts por contato; uso e custo por
token; reenvio automático.

### Key Entities

- **Credencial de IA**: por conta e provedor; token cifrado, forma mascarada, estado.
- **Agente**: por conexão; ligado, pausado e motivo, provedor, modelo, modo, prompt, fuso, aceite versionado.
- **Faixa de atendimento**: dia da semana, início e fim.
- **Marca de contato manual**: por conexão e contato.
- **Gatilho/Resposta do agente**: mensagem de origem, resultado, motivo, rascunho (texto, expiração, decisão).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 0 respostas, rascunhos e chamadas ao provedor para grupo, contato manual, agente desligado, fora da janela,
  gatilho anterior à ativação ou sem aceite, em testes de cada condição de FR-005 e de corrida: marcar manual durante a chamada ao provedor (resultado "cancelado", 0 envios) e entre a decisão e o despacho (0 envios); depois do despacho, 1 envio contado.
- **SC-002**: 0 ocorrências do token (ou de prompt e conteúdo) em respostas de API, logs de todos os serviços e erros,
  verificadas por varredura com valores sintéticos; token cifrado em repouso comprovado no banco real.
- **SC-003**: 1 resposta por gatilho em 100% dos testes de repetição, rajada de mensagens e aprovação duplicada.
- **SC-004**: Em modo aprovação, 0 mensagens enviadas ao contato sem aprovação.
- **SC-005**: 0 acesso cruzado entre contas a token, configuração, rascunhos e registros (inclusive administrador).
- **SC-006**: Rascunho, registro e marca vencem com a retenção e somem em "apagar tudo", verificado por `check:retention`.
- **SC-007**: Falha do provedor (erro, prazo, cota, resposta inválida) resulta em 0 envios e 1 registro com motivo.
- **SC-008**: Tetos de 6 por conversa e 30 por conexão por hora nunca excedidos em teste de carga sintética.

## Assumptions

- Um número por conta hoje; o modelo já permite várias conexões, cada uma com o próprio agente.
- Identificadores de modelo mudam com o tempo: a plataforma não os valida além de aceitar o que o provedor aceita.
- O texto enviado ao provedor sai do dispositivo da plataforma para um terceiro escolhido pela dona; a base legal e a
  revisão jurídica (LGPD) seguem como pendência humana da 008.
- Atualização da tela por consulta periódica (até 10 s), como na 005.
- Custo dos tokens é da dona; a plataforma não mede nem limita gasto além dos tetos de FR-012 (medição é da 007).
- A janela usa o fuso informado; mudanças de horário de verão seguem o fuso IANA.
