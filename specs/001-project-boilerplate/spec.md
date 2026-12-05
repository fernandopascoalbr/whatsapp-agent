# Feature Specification: Base do Projeto (Boilerplate)

**Feature Branch**: `feat/001-project-boilerplate` (ainda não criada)

**Created**: 2026-12-05

**Status**: Draft (esclarecimentos concluídos, pronto para o plan)

**Input**: User description: "boilerplate do projeto. Esse projeto será uma plataforma onde voce consegue visualizar todas as informações do whatsapp e conectar um agente para responder mensagens por você. Existirá duas maneiras do agente se conectar, uma passando um token de alguma IA (a partir dai a plataforma consegue fazer chamadas para responder mensagens) e outra pelo openrouter (com token e valores gerenciados pela própria plataforma. O projeto será um monorepo, pode utilizar pnpm para isso, frontend react, backend nest, o ambiente sobe com docker-compose inicialmente. Para proxy do whatsapp usaremos evolution api. usaremos node 24. Nessa US voce deve estruturar somente a base do projeto, como irá rodar e conectar os pontos. Posteriormente irei criar uma outra US com mais detalhes sobre frontend react (libs, organização, etc) e backend nest (organizacao de pastas, proxyes, etc). Seu objetivo e organizar o macro e delimitar como a comunicação, build e pipeline da aplicação deverá acontecer para subir o ambiente."

## Contexto e Objetivo

A plataforma permitirá visualizar as informações de uma conta de WhatsApp e conectar um agente de IA
que responde mensagens pelo usuário, com token de IA próprio ou via OpenRouter gerenciado pela
plataforma. **Nada disso é entregue por esta feature.**

Esta feature entrega a base sobre a qual as próximas serão construídas: um repositório único que
qualquer pessoa desenvolvedora consegue clonar, preparar, construir, verificar e subir, com as partes
da aplicação conversando entre si pelos caminhos permitidos. O valor está em eliminar montagem manual
de ambiente e em fixar as fronteiras de comunicação antes que exista código de produto.

A base também comprova a ligação com o WhatsApp de ponta a ponta: o desenvolvedor pareia um número
real lendo um QR code com o celular, e os avisos reais chegam ao backend. Com isso, mensagens pessoais
passam pelo ambiente, e os cuidados de privacidade e de acesso valem desde esta feature.

**Persona**: quem desenvolve e opera o projeto (doravante "desenvolvedor"). Quando acessa funções
protegidas, é chamado de **operador**; ele é o dono dos dados do número pareado. Não há usuário final
nesta feature.

**Partes da aplicação** (termos usados neste documento):

- **Interface web**: o que é aberto no navegador.
- **Backend**: o único ponto que a interface web acessa.
- **Integração de WhatsApp**: o serviço intermediário entre a plataforma e o WhatsApp.
- **Ambiente**: o conjunto das partes acima, e dos serviços de apoio que elas exigirem, rodando na
  máquina do desenvolvedor.

**Termos da ligação com o WhatsApp**:

- **Pareamento**: vínculo de um número real à integração de WhatsApp, feito pela leitura de um QR code.
- **Sessão de WhatsApp**: o vínculo ativo e os dados que o mantêm.
- **Aviso**: notificação enviada pela integração de WhatsApp ao backend quando algo acontece.

## Clarifications

### Session 2026-12-05

- Q: As funcionalidades de produto (visualizar o WhatsApp, agente, token próprio, OpenRouter,
  cobrança) entram nesta feature? → A: Não. São apenas contexto (orientação recebida junto do pedido).
- Q: Quem é o usuário desta feature? → A: Quem desenvolve e opera o projeto (orientação recebida
  junto do pedido).
- Q: Bibliotecas e organização interna da interface web e do backend entram nesta feature? → A: Não.
  Serão tratadas em histórias futuras (descrição original e constitution, Princípio VI).
- Q: Até onde vai a ligação com a integração de WhatsApp? → A: O backend alcança a integração com
  autenticação e recebe avisos reais dela, com pareamento de um número real por QR code: "Você lê um
  QR code com o celular e os avisos reais chegam ao backend. Mensagens pessoais passam pelo ambiente,
  o que exige mais cuidado com privacidade e acesso já agora." (resposta do humano)
- Q: Qual o alcance do pipeline? → A: Somente local, com comandos documentados. (resposta do humano)
- Q: Qual o modo de uso do ambiente em compose? → A: Executa a aplicação construída e também oferece
  um modo de desenvolvimento com mudanças refletidas automaticamente. (resposta do humano)
- Q: Como o operador comprova o acesso e onde vê o QR code? → A: "Tela web + senha única": "Você
  define um segredo na configuração local, informa-o na interface web e lê o QR code na própria tela.
  Sem cadastro de usuários." (resposta do humano)

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Subir o ambiente a partir de um clone limpo (Priority: P1)

Como desenvolvedor, quero clonar o repositório, preencher a configuração local seguindo a documentação
e subir todo o ambiente com um único comando, para começar a trabalhar sem montar nada à mão.

**Why this priority**: sem um ambiente que sobe de forma repetível, nenhuma outra feature pode ser
desenvolvida, revisada ou depurada.

**Independent Test**: em uma máquina que tenha apenas os pré-requisitos documentados, clonar o
repositório, seguir a documentação e confirmar que todas as partes ficam saudáveis e que a interface
web abre no navegador.

**Acceptance Scenarios**:

1. **Dado** um clone limpo e uma máquina com os pré-requisitos documentados, **Quando** o desenvolvedor
   cria a configuração local a partir do arquivo de exemplo, preenche os valores conforme a
   documentação e executa o comando de subida, **Então** todas as partes do ambiente ficam saudáveis
   sem nenhum outro passo manual.
2. **Dado** o ambiente saudável, **Quando** o desenvolvedor abre o endereço documentado da interface
   web no navegador, **Então** uma página inicial é exibida.
3. **Dado** que um item obrigatório da configuração local está ausente ou vazio, **Quando** o
   desenvolvedor tenta subir o ambiente, **Então** a subida falha com uma mensagem que indica o nome do
   item faltante, sem exibir valores de segredos.
4. **Dado** um ambiente em execução, **Quando** o desenvolvedor usa o comando documentado para
   pará-lo e depois sobe novamente, **Então** o ambiente volta saudável e os dados locais são
   preservados.
5. **Dado** um ambiente com dados locais, **Quando** o desenvolvedor usa o comando documentado de
   limpeza completa e sobe novamente, **Então** o ambiente volta saudável e sem os dados anteriores.

---

### User Story 2 - Confirmar que as partes estão conectadas (Priority: P2)

Como desenvolvedor, quero ver rapidamente se a interface web alcança o backend e se o backend alcança
a integração de WhatsApp, para saber onde está o problema quando algo não funciona.

**Why this priority**: um ambiente "no ar" com partes desconectadas não serve de base. A conexão entre
os pontos é o objetivo declarado do pedido.

**Independent Test**: com o ambiente no ar, consultar o estado na interface web, derrubar uma parte de
cada vez e confirmar que o estado indica qual ligação falhou. Não requer conta real de WhatsApp.

**Acceptance Scenarios**:

1. **Dado** o ambiente saudável, **Quando** o desenvolvedor abre a página inicial, **Então** ela mostra,
   a partir de informação obtida do backend, que o backend está disponível e que a integração de
   WhatsApp está disponível.
2. **Dado** a integração de WhatsApp parada e o backend no ar, **Quando** a página inicial é carregada,
   **Então** ela indica a integração de WhatsApp como indisponível e o backend como disponível.
3. **Dado** o backend parado, **Quando** a página inicial é carregada, **Então** ela informa que o
   backend está indisponível, em vez de ficar em branco ou em carregamento sem fim.
4. **Dado** uma credencial incorreta da integração de WhatsApp na configuração local, **Quando** o
   estado é consultado, **Então** a integração aparece como não conectada e nenhuma credencial é
   exibida na resposta, na página ou nos logs.
5. **Dado** o ambiente saudável, **Quando** o desenvolvedor inspeciona as chamadas feitas pela
   interface web, **Então** todas têm o backend como destino, além da obtenção da própria interface.

---

### User Story 3 - Parear um número real e comprovar a chegada de avisos (Priority: P2)

Como operador, quero parear meu número de WhatsApp lendo um QR code com o celular e comprovar que os
avisos reais chegam ao backend, para saber que a ligação com o WhatsApp funciona de ponta a ponta sem
expor minhas conversas.

**Why this priority**: é a profundidade de conexão escolhida para a base. Depende do ambiente no ar
(US1) e trata os dados mais sensíveis do projeto.

**Independent Test**: roteiro manual documentado, com um número real: acessar a função protegida,
parear, provocar um evento no WhatsApp, confirmar o registro do aviso, desconectar. Os comportamentos
de acesso, rejeição e privacidade são também comprovados por testes automatizados com dados
sintéticos, sem WhatsApp real.

**Acceptance Scenarios**:

1. **Dado** uma pessoa que não informou o segredo de operador, **Quando** tenta obter o QR code,
   consultar a sessão ou os avisos, ou desconectar o número, pela interface web ou diretamente no
   backend, **Então** o pedido é recusado e nada sobre a sessão é revelado.
2. **Dado** o segredo de operador definido na configuração local, **Quando** o operador o informa
   corretamente na interface web, **Então** passa a ter acesso às funções de sessão e avisos, sem
   criar usuário.
3. **Dado** a interface web, **Quando** é informado um segredo incorreto, **Então** o acesso é negado
   com uma mensagem que não revela o segredo nem o estado da sessão.
4. **Dado** o operador autenticado e nenhum número pareado, **Quando** solicita o pareamento, **Então**
   um QR code legível pelo celular é exibido na própria tela.
5. **Dado** um QR code válido, **Quando** o operador o lê com o celular, **Então** o estado da sessão
   exibido passa a "conectado".
6. **Dado** um número conectado, **Quando** uma mensagem é recebida nele, **Então** o backend registra a
   chegada de um aviso, e o operador vê na interface web o tipo, o horário e a quantidade de avisos,
   sem conteúdo de mensagem, mídia, nome ou número de contato.
7. **Dado** o backend no ar, **Quando** chega um aviso sem origem autenticada ou com formato inválido,
   **Então** ele é rejeitado e não é contabilizado como aviso recebido.
8. **Dado** um número conectado, **Quando** o ambiente é parado e subido novamente, **Então** a sessão
   volta sem exigir novo QR code, desde que o vínculo não tenha sido removido no celular.
9. **Dado** um número conectado, **Quando** o operador o desconecta, **Então** o estado passa a "não
   conectado" e novos avisos daquela sessão deixam de chegar.
10. **Dado** uma execução completa do roteiro, **Quando** os logs de todas as partes são
    inspecionados, **Então** não há conteúdo de mensagem, mídia, nome, número de contato, QR code nem
    segredo.
11. **Dado** o segredo de operador ausente ou mantido com o valor do arquivo de exemplo, **Quando** o
    desenvolvedor tenta subir o ambiente, **Então** a subida falha nomeando o item, sem exibir o valor.

---

### User Story 4 - Instalar, construir e verificar com comandos únicos (Priority: P2)

Como desenvolvedor, quero comandos documentados para instalar dependências, construir, testar e
verificar o estilo do código de todo o repositório, para saber se uma mudança está apta antes de
abrir um PR.

**Why this priority**: a constitution exige build, testes e lint aprovados antes de qualquer PR; as
próximas features dependem dessa esteira desde o primeiro dia.

**Independent Test**: em um clone limpo, executar cada comando documentado e confirmar sucesso; depois
introduzir uma falha proposital de cada tipo e confirmar que o comando correspondente reprova.

**Acceptance Scenarios**:

1. **Dado** um clone limpo, **Quando** o desenvolvedor executa a instalação a partir da raiz do
   repositório, **Então** as dependências de todas as partes são instaladas exatamente nas versões
   travadas no repositório.
2. **Dado** as dependências instaladas, **Quando** o desenvolvedor executa, a partir da raiz, os
   comandos de build, de testes e de lint, **Então** cada um cobre todas as partes com código próprio
   e termina com sucesso.
3. **Dado** um teste que falha, um erro de build ou uma violação de lint em qualquer parte, **Quando**
   o comando correspondente é executado, **Então** ele termina com falha e identifica a parte e o
   problema.
4. **Dado** uma máquina sem conta de WhatsApp, sem tokens de IA e sem segredos reais, **Quando** os
   testes são executados, **Então** todos passam.
5. **Dado** uma versão do runtime diferente da exigida pelo projeto, **Quando** o desenvolvedor executa
   a instalação, **Então** recebe um erro claro informando a versão exigida.
6. **Dado** o ambiente no modo de desenvolvimento, **Quando** o desenvolvedor altera o código da
   interface web ou do backend, **Então** a mudança passa a valer automaticamente, sem comando de
   reconstrução ou reinício.
7. **Dado** o ambiente no modo de execução construída, **Quando** o código é alterado, **Então** o que
   está em execução só muda depois que o desenvolvedor reconstrói pelo comando documentado.
8. **Dado** somente a máquina local e os comandos documentados, **Quando** o desenvolvedor percorre a
   sequência de instalar, verificar, construir e subir, **Então** ela se completa sem depender de
   serviço remoto de verificação ou de publicação.

---

### User Story 5 - Entender o desenho macro antes de evoluir (Priority: P3)

Como desenvolvedor, quero uma documentação curta com as partes do repositório, quem fala com quem e
como o ambiente é construído e iniciado, para criar as próximas histórias sem redescobrir ou violar
as fronteiras.

**Why this priority**: orienta as histórias futuras de interface web e backend, mas o ambiente já
entrega valor sem ela.

**Independent Test**: uma pessoa que não participou da feature responde, usando apenas a documentação,
onde fica cada parte, quais comunicações são permitidas, como configurar e quais comandos existem.

**Acceptance Scenarios**:

1. **Dado** o repositório, **Quando** o desenvolvedor lê a documentação inicial, **Então** encontra os
   pré-requisitos, os passos de configuração e os comandos de instalar, construir, testar, verificar
   estilo, subir, ver logs, parar e limpar o ambiente.
2. **Dado** a documentação, **Quando** o desenvolvedor consulta o desenho de comunicação, **Então**
   cada ligação entre partes informa quem inicia, para que serve e como é autenticada, e as ligações
   proibidas estão declaradas.
3. **Dado** o arquivo de exemplo de configuração, **Quando** o desenvolvedor o lê, **Então** cada item
   tem uma descrição, indica se é obrigatório e contém apenas valor fictício.
4. **Dado** o ambiente no ar, **Quando** o desenvolvedor compara os pontos de acesso abertos na
   máquina com a lista documentada, **Então** eles coincidem e cada um tem um motivo registrado.
5. **Dado** o repositório, **Quando** o desenvolvedor inspeciona as versões declaradas, **Então** o
   runtime usa a mesma versão principal no uso local, no build e na execução, e nenhum componente de
   terceiros do ambiente está sem versão explícita.
6. **Dado** a documentação, **Quando** o desenvolvedor a consulta antes de parear um número, **Então**
   encontra o roteiro de pareamento e desconexão com resultados esperados, o aviso de que mensagens
   reais passam pelo ambiente, o que a integração de WhatsApp retém e a única comunicação externa que
   envolve mensagens.

---

### Edge Cases

- Porta necessária já em uso na máquina: a subida falha identificando o conflito, e a documentação
  explica como resolver sem alterar arquivos versionados.
- Integração de WhatsApp ou serviço de apoio demora a ficar pronto: as partes dependentes aguardam ou
  tentam novamente, sem exigir intervenção manual.
- Integração de WhatsApp cai com o ambiente no ar: o backend continua respondendo e, quando ela volta,
  o estado se recupera sem reiniciar o restante.
- Valores fictícios do arquivo de exemplo mantidos em itens que exigem valor próprio: a documentação
  deixa claro quais precisam ser trocados antes da primeira subida.
- Arquivo real de configuração local presente no diretório: ele não pode ser incluído no
  versionamento nem nos artefatos construídos.
- Falha de build durante a subida: a subida não prossegue silenciosamente com uma versão antiga e a
  parte que falhou é identificada.
- QR code expira antes da leitura: o operador consegue obter um novo sem reiniciar o ambiente.
- Pareamento solicitado com um número já conectado: a sessão atual não é substituída sem que o
  operador a desconecte antes.
- Vínculo removido pelo celular ou sessão perdida: o estado passa a "não conectado" e é possível
  parear novamente.
- Aviso chega com o backend fora do ar: recuperar avisos perdidos não é requisito desta feature.
- Aviso de tipo desconhecido, mas autenticado e bem formado: não derruba o backend nem gera registro
  de conteúdo.
- Limpeza completa com número ainda pareado: os dados locais da sessão são apagados, e a documentação
  orienta a desconectar antes ou a remover o dispositivo vinculado no celular.
- Dependência alterada no modo de desenvolvimento: a documentação indica o passo necessário.
- Dependência alterada sem atualizar o registro de versões travadas: a instalação usada para
  verificação e construção reprova.

## Requirements *(mandatory)*

### Functional Requirements

**Repositório e preparação**

- **FR-001**: O projeto MUST residir em um repositório único no qual interface web e backend são
  partes separadas e identificáveis, gerenciáveis a partir da raiz.
- **FR-002**: O repositório MUST conter um arquivo de exemplo de configuração local com todos os itens
  necessários ao ambiente, cada um descrito, marcado como obrigatório ou opcional e preenchido somente
  com valor fictício. Arquivos reais de configuração MUST estar excluídos do versionamento.
- **FR-003**: A documentação do repositório MUST listar os pré-requisitos da máquina, com versões, e
  os passos completos do clone até o ambiente saudável.

**Ambiente**

- **FR-004**: Um único comando documentado MUST construir o que for necessário e subir todas as partes
  do ambiente, incluindo os serviços de apoio exigidos por elas.
- **FR-005**: Cada parte do ambiente MUST ter um estado de saúde consultável, e o desenvolvedor MUST
  conseguir ver, por comando documentado, o estado e os logs de cada uma.
- **FR-006**: MUST existir comandos documentados para parar o ambiente preservando dados e para
  limpá-lo por completo.
- **FR-007**: A ausência de item obrigatório de configuração MUST interromper a subida com mensagem que
  nomeie o item.

**Comunicação entre as partes**

- **FR-008**: A interface web MUST se comunicar somente com o backend.
- **FR-009**: Somente o backend MUST usar a credencial da integração de WhatsApp para operá-la. Essa
  credencial MUST NOT estar presente em nada entregue ao navegador.
- **FR-010**: O backend MUST informar o próprio estado e o estado da ligação com a integração de
  WhatsApp, distinguindo disponível de indisponível ou não autenticada, sem expor segredos, endereços
  internos sensíveis ou dados pessoais.
- **FR-011**: A página inicial da interface web MUST exibir os estados de FR-010 e MUST informar de
  forma explícita quando o backend não responde.
- **FR-012**: O backend MUST alcançar a integração de WhatsApp com autenticação e MUST receber dela
  avisos reais sobre o número pareado.
- **FR-013**: Somente os pontos de acesso cuja necessidade esteja justificada MUST ficar acessíveis a
  partir da máquina do desenvolvedor, e MUST NOT ficar acessíveis a outras máquinas da rede; a
  documentação MUST listar cada um e seu motivo.

**Pareamento, sessão e avisos**

- **FR-023**: O operador MUST conseguir parear um número real lendo um QR code com o celular, consultar
  se a sessão está conectada e desconectá-la. A base trata um único número por vez.
- **FR-024**: Obter o QR code, consultar a sessão ou os avisos e desconectar MUST exigir acesso de
  operador autenticado. O operador comprova o acesso informando na interface web um segredo único,
  definido na configuração local, e nela vê o QR code. Não há cadastro de usuários. O backend MUST
  fazer a verificação. Sem o segredo configurado, ou com o valor do arquivo de exemplo, a subida MUST
  falhar (FR-007).
- **FR-025**: O backend MUST aceitar somente avisos de origem autenticada e com formato válido,
  rejeitando os demais.
- **FR-026**: O operador MUST conseguir comprovar a chegada de avisos reais por tipo, horário e
  quantidade. Nenhum conteúdo de mensagem, mídia, nome ou número de contato MUST ser exibido.

**Segurança e privacidade**

- **FR-014**: Segredos, inclusive o segredo de operador, MUST NOT ser versionados, embutidos nos
  artefatos construídos, entregues pela plataforma ao navegador, nem aparecer em respostas, logs ou
  mensagens de erro. O segredo de operador é digitado pelo operador e MUST NOT ser exibido em claro.
- **FR-015**: Nenhuma parte do ambiente, inclusive componentes de terceiros, MUST registrar em log
  conteúdo de mensagens, mídias, nomes ou números de contatos. Testes, exemplos, documentação,
  artefatos do Spec Kit e evidências de verificação manual MUST NOT conter dados reais.
- **FR-027**: O backend MUST NOT armazenar conteúdo de mensagens, mídias, nomes ou números de
  contatos recebidos nos avisos. A integração de WhatsApp MUST reter somente o necessário para manter a
  sessão e entregar avisos; o que ela retiver MUST estar documentado.
- **FR-028**: O QR code e os dados da sessão são dados sensíveis: o QR code MUST ser entregue somente
  ao operador autenticado; nenhum dos dois vai para logs ou versionamento; os dados da sessão ficam
  somente no ambiente local e a limpeza completa os apaga.
- **FR-029**: Dados de mensagens MUST NOT ser enviados a nenhum serviço externo. A única comunicação
  externa que os envolve é a ligação entre a integração de WhatsApp e o próprio WhatsApp, com a
  finalidade de manter a sessão pareada e receber avisos.

**Build, verificação e pipeline**

- **FR-016**: MUST existir comandos documentados, executáveis a partir da raiz, para instalar, construir,
  testar e verificar estilo de todas as partes, com resultado de falha quando houver problema.
- **FR-017**: As versões das dependências MUST ser travadas e versionadas, os componentes de terceiros
  do ambiente MUST ter versão explícita, e a mesma versão principal do runtime exigida pela
  constitution MUST valer no desenvolvimento local, no build e na execução.
- **FR-018**: Cada parte com código próprio MUST ter ao menos um teste automatizado que comprove seu
  comportamento nesta feature, sem depender de conta de WhatsApp, provedores de IA ou segredos reais.
  A proteção de acesso (FR-024), a aceitação e rejeição de avisos (FR-025) e o não registro de dados
  pessoais (FR-026, FR-027) MUST ser testados com avisos sintéticos. O pareamento com número real MUST
  ser verificado manualmente, por roteiro documentado com resultado esperado.
- **FR-019**: O pipeline MUST ser somente local: comandos documentados para instalar, verificar,
  construir e subir a aplicação, em ordem definida.
- **FR-020**: O ambiente em compose MUST oferecer dois modos, cada um com comando documentado: execução
  da aplicação construída e desenvolvimento, no qual mudanças no código da interface web e do backend
  são refletidas automaticamente. As regras de comunicação, segurança e privacidade valem nos dois.

**Documentação do desenho macro**

- **FR-021**: O repositório MUST documentar as partes, suas responsabilidades, cada comunicação entre
  elas (direção, finalidade e autenticação), as comunicações proibidas e a ordem de construção e
  inicialização. A documentação MUST também trazer o roteiro de pareamento e desconexão e avisar que
  mensagens reais passam pelo ambiente.
- **FR-022**: A base MUST NOT fixar bibliotecas, padrões de organização interna da interface web ou do
  backend além do mínimo necessário para atender a este spec; essas decisões pertencem a histórias
  futuras.

### Fora de Escopo

- Visualização de conversas, mensagens, contatos, mídias ou histórico do WhatsApp.
- Envio ou resposta de mensagens, e qualquer processamento ou armazenamento do conteúdo recebido; os
  avisos servem apenas para comprovar a ligação.
- Vários números ou várias sessões ao mesmo tempo, e recuperação de avisos perdidos.
- Agente de IA, cadastro de token de IA do usuário, ligação com provedores de IA ou com o OpenRouter,
  valores, cobrança e consumo.
- Cadastro de usuários, contas múltiplas, papéis, recuperação de senha e login de usuários da
  plataforma. Está no escopo somente o acesso de operador por segredo único (FR-024).
- Modelagem de dados de produto.
- Escolha detalhada de bibliotecas, organização de pastas internas, proxies e padrões da interface web
  e do backend.
- Verificação automática em serviço remoto, publicação de artefatos e implantação.
- Produção, domínios, certificados, escalabilidade, monitoramento e cópias de segurança.

### Key Entities *(include if feature involves data)*

A feature não cria dados de produto. Os conceitos relevantes são:

- **Parte do ambiente**: componente em execução, com responsabilidade, estado de saúde, ligações
  permitidas e dependências de inicialização.
- **Item de configuração**: nome, descrição, obrigatoriedade, indicação de segredo e quais partes o
  utilizam.
- **Acesso de operador**: comprovado pelo segredo único da configuração local; não há entidade de
  usuário.
- **Sessão de WhatsApp**: vínculo com o único número pareado e seu estado (conectado ou não).
- **Registro de aviso**: tipo, horário e contagem; sem conteúdo nem dados de contato.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Um desenvolvedor que nunca viu o projeto sai do clone ao ambiente saudável em até 15
  minutos, incluindo o primeiro download e construção em conexão de banda larga, usando somente a
  documentação do repositório.
- **SC-002**: Depois da configuração preenchida, a subida completa exige exatamente 1 comando, em
  qualquer dos dois modos.
- **SC-003**: Subidas seguintes, sem mudança de código ou dependências, ficam saudáveis em até 2
  minutos.
- **SC-004**: Em 10 ciclos consecutivos de parar e subir o ambiente, 10 terminam saudáveis sem
  intervenção manual.
- **SC-005**: Com uma parte parada, o desenvolvedor identifica qual ligação falhou em até 1 minuto
  usando a página inicial ou os comandos documentados.
- **SC-006**: Instalação, build, testes e lint terminam com sucesso em um clone limpo, e 100% das
  falhas propositais de cada tipo são detectadas pelo comando correspondente.
- **SC-007**: Zero segredos reais no repositório, nos artefatos construídos e nos logs de uma execução
  completa. Nenhuma credencial da integração de WhatsApp ou segredo de configuração é entregue ao
  navegador; o QR code só é apresentado ao operador autenticado.
- **SC-008**: 100% das ligações entre partes existentes no ambiente constam na documentação do desenho
  macro.
- **SC-009**: Com o ambiente no ar, o operador pareia o número seguindo o roteiro em até 3 minutos.
- **SC-010**: Um evento real no número pareado aparece como aviso recebido em até 30 segundos.
- **SC-011**: 100% das tentativas sem acesso de operador às funções de sessão e avisos, e dos avisos
  não autenticados, são recusadas.
- **SC-012**: Após o roteiro com número real, há zero ocorrências de conteúdo de mensagem ou dado de
  contato nos logs e no armazenamento do backend.
- **SC-013**: No modo de desenvolvimento, uma mudança de código passa a valer em até 10 segundos.

## Assumptions

- A pilha tecnológica (monorepo com pnpm, React, NestJS, Node 24, Evolution API e docker-compose) é
  restrição dada pelo humano e registrada na constitution; o como aplicá-la pertence ao plan.
- O ambiente desta feature roda na máquina do desenvolvedor; macOS e Linux são os sistemas
  considerados. Windows não é requisito desta feature.
- Serviços de apoio que a integração de WhatsApp ou outra parte exigir para funcionar fazem parte do
  ambiente; quais são e a justificativa de cada um pertencem ao plan.
- Nenhum token de IA ou do OpenRouter é necessário para configurar, subir ou testar o ambiente.
- A consulta de disponibilidade das partes (FR-010) pode ser feita sem autenticação por não expor
  mensagens, contatos, sessões nem tokens. Tudo o que se refere à sessão e aos avisos exige acesso de
  operador (FR-024), conforme o Princípio II da constitution, que não admite exceção.
- O número pareado é do próprio operador ou usado com autorização do dono. Recomenda-se um número de
  teste.
- A integração com o WhatsApp está sujeita às regras do WhatsApp; a documentação registra o risco de
  restrição do número pareado.
- O acesso ao ambiente é somente pela própria máquina; acesso remoto não é requisito.
- O segredo de operador é provisório para a base; o modelo de autenticação de usuários pertence a uma
  história futura. Duração do acesso e troca do segredo seguem o que o plan definir, respeitando
  FR-014 e FR-024; regras de complexidade e bloqueio por tentativas não são requisito desta feature.
- A página inicial é provisória, sem requisitos de identidade visual, idiomas ou acessibilidade além
  de ser legível.
- Os tempos dos critérios de sucesso são metas iniciais propostas pelo Product Owner.

## Dependencies

- Constitution 1.0.0 (`.specify/memory/constitution.md`), ainda pendente de aprovação humana.
- Disponibilidade para download dos componentes de terceiros na primeira instalação e subida.
- Para a verificação manual: um celular com um número de WhatsApp e conexão com a internet.
