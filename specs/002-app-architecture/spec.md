# Feature Specification: Arquitetura da Aplicação

**Feature Branch**: `feat/002-app-architecture`

**Created**: 2026-12-05

**Status**: Draft (esclarecimentos concluídos, pronto para o plan)

**Input**: User description: "002-app-architecture: organização do React e do Nest, i18n (en, es), tokens
de tema, Tailwind e shadcn/ui, responsividade, acesso ao banco. Depende de 001 (concluída)."
(entrega registrada em `docs/roadmap.md`)

## Contexto e Objetivo

A feature 001 entregou o ambiente, a comunicação entre as partes, o pareamento de um número e uma
página provisória: sem idiomas definidos, sem identidade visual, sem organização interna e sem armazenamento
próprio da aplicação. As features 003 a 008 (contas, conexões, caixa de entrada, agente, créditos e
endurecimento) acrescentarão muitas telas, mensagens e dados.

Esta feature prepara a aplicação para recebê-las: define onde cada coisa fica na interface web e no
backend, faz a interface falar inglês e espanhol, centraliza as cores, padroniza a aparência, garante o
uso em telas estreitas e largas e dá ao backend um armazenamento próprio e evolutivo. Tudo isso é
aplicado ao que já existe: o estado das ligações, o acesso de operador, o pareamento e o painel do
operador. **Nenhuma função de produto nova é entregue.**

**Personas**:

- **Operador**: quem usa a interface web (estado, acesso, pareamento e avisos). Continua sendo o mesmo
  da feature 001; ainda não há usuários nem contas.
- **Desenvolvedor**: quem evolui o projeto, inclusive os agentes que implementarão as próximas
  features.

**Termos**:

- **Interface web**, **backend**, **integração de WhatsApp**, **ambiente**, **operador**, **sessão de
  WhatsApp** e **aviso**: como definidos na spec 001.
- **Área funcional**: conjunto de comportamentos sobre o mesmo assunto. Hoje: estado das ligações,
  acesso de operador, sessão de WhatsApp (pareamento) e avisos.
- **Catálogo de mensagens**: conjunto único dos textos que a interface web mostra, em cada idioma.
- **Token de cor**: nome de um papel de cor (por exemplo fundo, texto, ação principal, alerta) cujo
  valor é definido em um único lugar.
- **Armazenamento da aplicação**: onde o backend guarda os dados que pertencem à plataforma, separado
  dos dados da integração de WhatsApp. A tecnologia é a fixada na constitution.
- **Armazenamento preparado**: estrutura na versão esperada pelo código e importação do registro antigo
  resolvida. O armazenamento só é **disponível** quando está preparado e acessível ao backend.
- **Credencial administrativa**: credencial do armazenamento com poderes de criação e manutenção, usada
  somente na preparação e na conferência, nunca pelo backend ou pela integração em execução.

## Clarifications

### Session 2026-12-05

Respondidas pelo Product Owner sem consulta ao humano e registradas em `docs/decisoes.md`.

- Q: Quais idiomas a interface oferece e qual é mostrado no primeiro acesso? → A: Somente inglês e
  espanhol; o português deixa a interface. No primeiro acesso vale a primeira preferência do navegador
  que seja inglês ou espanhol; sem nenhuma, inglês. A escolha manual prevalece e é lembrada naquele
  navegador. Motivo: `docs/produto.md` pede "i18n com inglês e espanhol, com todas as mensagens
  padronizadas nesses idiomas"; ainda não há conta onde guardar a preferência.
- Q: Quais textos entram na tradução? → A: Tudo o que a interface web mostra ou anuncia ao usuário. O
  backend continua respondendo com códigos e valores estáveis, que a interface traduz. Mensagens de
  terminal, logs e documentação do repositório não mudam de idioma. Motivo: o requisito está na seção
  "Interface" de `docs/produto.md`; um único lugar de tradução é o mais simples.
- Q: O que significa "cores configuráveis" nesta feature? → A: Quem desenvolve altera o valor de um
  token em um único lugar do repositório e reconstrói a aplicação. Há um só tema, claro. Sem editor de
  cores na tela, sem tema escuro e sem configuração por conta ou por ambiente. Motivo: é a opção mais
  simples que atende `docs/produto.md`; as demais podem ser acrescentadas depois sobre os mesmos
  tokens.
- Q: Que dados passam a ficar no armazenamento da aplicação nesta feature? → A: Somente o registro de
  avisos (tipo, horário e quantidade), hoje em arquivo. O registro existente é importado uma única vez
  e o arquivo original é preservado sem alteração. Os acessos de operador continuam em memória e não há
  dados de contas, conversas ou outros dados de produto. Motivo: sem um dado real, o acesso ao
  armazenamento não pode ser comprovado de ponta a ponta; os avisos são o único dado da aplicação, não
  têm conteúdo pessoal, e preservar o arquivo evita perda e permite voltar atrás (Princípio VI).
- Q: O que o operador percebe quando o armazenamento fica indisponível com o ambiente no ar? → A: O
  backend continua respondendo, a página de estado mostra o armazenamento como indisponível, a consulta
  de avisos informa a falha e os avisos recebidos não são confirmados como registrados. Acesso de
  operador, sessão e pareamento continuam funcionando. Na subida, porém, o ambiente só fica saudável
  com o armazenamento preparado. Motivo: mesmo tratamento já dado à integração de WhatsApp na 001, sem
  fingir sucesso; falhar na subida expõe cedo uma configuração errada.

### Revisão do Auditor, ciclo 1 (2026-12-05)

- Q: O isolamento entre dados da aplicação e da integração vale nos dois sentidos? → A: Sim. Nenhuma
  das credenciais usadas em execução alcança os dados da outra parte, também em ambiente atualizado da
  001. A única exceção é a credencial administrativa, fora das partes em execução. Motivo: menor
  privilégio (constitution, Princípios I e II); a credencial que a integração usa hoje tem poderes
  totais sobre o serviço de banco em que está.
- Q: O que acontece se o backend reinicia com o armazenamento fora? → A: Ele volta a responder, informa
  o armazenamento como indisponível e mantém acesso de operador, sessão e pareamento, mas não fica
  saudável até preparar o armazenamento, o que faz sozinho quando ele volta. Uma subida nessas
  condições falha em até 3 minutos. Motivo: o operador não perde o que não depende do armazenamento, e
  a subida continua expondo o problema.
- Q: Um aviso não confirmado pode ser gravado depois? → A: O backend não guarda nem regrava avisos não
  confirmados. Só quando o resultado da gravação é incerto (o armazenamento para de responder durante
  ela) um reenvio pode contar em dobro. Motivo: eliminar o caso exigiria guardar identificadores dos
  avisos, o que a privacidade desaconselha; as contagens servem para comprovar a ligação.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Usar a interface em inglês ou espanhol (Priority: P1)

Como operador, quero ver toda a interface em inglês ou em espanhol e trocar de idioma quando quiser,
para entender estados, ações e erros sem ambiguidade.

**Why this priority**: é requisito de produto para todas as features, e cada tela criada antes dele
vira retrabalho.

**Independent Test**: abrir a interface com o navegador preferindo inglês, espanhol e um terceiro
idioma; percorrer estado, entrada de operador, pareamento e painel com integração simulada; trocar o
idioma no meio do uso.

**Acceptance Scenarios**:

1. **Dado** um navegador sem escolha anterior cuja primeira preferência suportada é espanhol
   (qualquer variante regional), **Quando** a interface é aberta, **Então** ela aparece inteiramente em
   espanhol.
2. **Dado** um navegador sem escolha anterior e sem inglês nem espanhol nas preferências, **Quando** a
   interface é aberta, **Então** ela aparece inteiramente em inglês.
3. **Dado** a interface aberta em qualquer tela, inclusive antes do acesso de operador, **Quando** a
   pessoa escolhe o outro idioma, **Então** todos os textos visíveis, inclusive alertas já exibidos,
   mudam sem recarregar a página e sem perder o acesso, o QR code exibido ou o que foi digitado.
4. **Dado** um idioma escolhido manualmente, **Quando** a página é recarregada ou reaberta no mesmo
   navegador, **Então** o idioma escolhido é mantido, mesmo que as preferências do navegador indiquem
   outro.
5. **Dado** um idioma ativo, **Quando** o painel mostra os avisos recebidos, **Então** os nomes dos
   tipos, os cabeçalhos, as datas, as horas e as quantidades seguem as convenções desse idioma, e o
   idioma declarado pela página é o ativo.
6. **Dado** uma recusa ou falha devolvida pelo backend (segredo incorreto, número já conectado,
   integração ou armazenamento indisponível, falha não prevista), **Quando** a interface a apresenta,
   **Então** mostra uma mensagem no idioma ativo, sem códigos internos, textos técnicos ou outro
   idioma.
7. **Dado** uma mensagem do catálogo ausente ou vazia em um dos idiomas, ou um texto visível escrito
   fora do catálogo, **Quando** a verificação automatizada do repositório é executada, **Então** ela
   reprova e identifica o problema.
8. **Dado** o glossário do repositório com um termo em inglês e um em espanhol para cada conceito,
   **Quando** os catálogos são revisados contra ele antes do merge, **Então** 100% das mensagens que
   citam um conceito do glossário usam o termo registrado.

---

### User Story 2 - Guardar os dados da aplicação em armazenamento próprio (Priority: P1)

Como desenvolvedor e operador, quero que o backend tenha um armazenamento próprio, que evolui de forma
controlada a cada versão sem perder dados, para que as próximas features guardem contas e conversas
sobre uma base confiável.

**Why this priority**: contas (003) e tudo o que vem depois dependem dele.

**Independent Test**: com avisos sintéticos, subir o ambiente a partir de uma instalação da feature
001 com registro de avisos existente, conferir a preservação, registrar novos avisos, parar e subir,
derrubar o armazenamento e religá-lo, e limpar o ambiente.

**Acceptance Scenarios**:

1. **Dado** um ambiente criado pela feature 001, com número pareado (simulado) e avisos registrados,
   **Quando** o desenvolvedor acrescenta os novos itens de configuração e executa o comando de subida,
   **Então** o ambiente fica saudável sem limpeza de dados e sem novo pareamento, e o painel mostra os
   mesmos tipos, horários e quantidades de antes.
2. **Dado** o registro antigo já importado, **Quando** o ambiente é parado e subido novamente ou o
   backend é reiniciado, **Então** as quantidades não são duplicadas e o arquivo original continua
   inalterado.
3. **Dado** um clone limpo, **Quando** o ambiente é subido, **Então** o armazenamento é criado e
   preparado sem nenhum passo manual além de preencher a configuração.
4. **Dado** o ambiente saudável, **Quando** chegam avisos autenticados, inclusive vários ao mesmo
   tempo, **Então** cada um é contabilizado exatamente uma vez e o total sobrevive a parar e subir.
5. **Dado** um item de configuração do armazenamento ausente, vazio ou com o valor de exemplo,
   **Quando** o desenvolvedor tenta subir, **Então** a subida falha nomeando o item, sem exibir
   valores.
6. **Dado** uma preparação do armazenamento que falha (credencial recusada, erro em uma etapa de
   evolução ou armazenamento já em versão mais nova que a do código), **Quando** o ambiente é subido,
   **Então** a subida falha em até 3 minutos contados do fim da construção, identificando o backend, os dados existentes permanecem intactos, nenhuma
   etapa fica pela metade e nenhum segredo ou dado aparece na mensagem ou nos logs.
7. **Dado** o ambiente saudável, **Quando** o armazenamento da aplicação fica inacessível ao backend
   sem que o backend reinicie, **Então** a página de estado o mostra como indisponível (sem endereço,
   versão, credencial ou dado), o backend como disponível e saudável e a integração com o seu próprio
   estado real; o acesso de operador, a sessão e o pareamento não falham por causa do backend; a
   consulta de avisos responde em até 4 segundos com falha, exibida como alerta; e um aviso recebido
   recebe em até 4 segundos uma resposta de não confirmação e não é gravado depois pelo backend.
8. **Dado** o armazenamento novamente acessível, **Quando** passam até 30 segundos, **Então** estado e
   avisos voltam ao normal e o backend está saudável, sem reiniciar nenhuma parte.
9. **Dado** o armazenamento inacessível, **Quando** o backend reinicia, **Então** ele volta a responder,
   informa o armazenamento como indisponível, aceita o acesso de operador, mantém sessão e pareamento,
   falha a consulta de avisos, não confirma avisos e permanece não saudável; e, quando o armazenamento
   volta, prepara-o e fica saudável sozinho em até 30 segundos.
10. **Dado** o armazenamento que não fica acessível, **Quando** o ambiente é subido, **Então** o comando
    falha em até 3 minutos contados do fim da construção, identificando a parte que não ficou saudável,
    sem apagar dados nem exibir segredos.
11. **Dado** um ambiente novo e um ambiente atualizado da 001, **Quando** se tenta ler, alterar, apagar
    ou mudar a estrutura dos dados da aplicação com a credencial da integração, e dos dados da
    integração com a credencial do backend, **Então** 100% das tentativas são recusadas nos dois
    ambientes, e cada parte continua funcionando com os próprios dados.
12. **Dado** um dado sintético não declarado plantado no armazenamento da aplicação (outro conjunto de
    registros, campo ou valor, como um tipo de aviso fora do conjunto), **Quando** a conferência de
    retenção é executada, **Então** ela reprova indicando o local, sem imprimir o valor; sem o dado
    plantado, aprova.
13. **Dado** um registro antigo que existe mas não pode ser lido (falta de permissão ou falha de
    leitura), **Quando** o ambiente é subido, **Então** a subida falha sem marcar a importação como
    feita, e, corrigida a causa, a subida seguinte importa tudo uma única vez.
14. **Dado** um ambiente com dados, **Quando** o desenvolvedor segue o procedimento documentado para
    trocar uma credencial nova do armazenamento, **Então** o ambiente volta saudável com o valor novo,
    o antigo deixa de valer e nenhum dado ou pareamento é perdido.
15. **Dado** o ambiente no ar, **Quando** são executadas a conferência de ambiente (`pnpm check:env`) e
    a de segredos (`pnpm check:secrets`), **Então** a primeira comprova que o armazenamento não tem
    porta publicada nem é alcançável pela interface web, e a segunda cobre as credenciais novas e não
    encontra ocorrências.
16. **Dado** um ambiente com dados, **Quando** é executado o comando de limpeza completa e uma nova
    subida, **Então** o armazenamento volta vazio.

---

### User Story 3 - Evoluir a interface e o backend em uma organização conhecida (Priority: P2)

Como desenvolvedor, quero uma organização documentada e verificada para a interface web e o backend,
com o código existente já adequado a ela, para saber onde colocar cada coisa nas próximas features sem
misturar responsabilidades.

**Why this priority**: é o que impede que cada feature invente sua própria estrutura. Entrega valor
junto com as histórias 1 e 2, que a exercitam.

**Independent Test**: uma pessoa ou agente que não participou da feature usa só a documentação para
dizer onde criar uma nova tela, uma nova operação do backend, uma mensagem, uma cor e um dado
persistido; depois introduz uma violação proposital das regras de dependência.

**Acceptance Scenarios**:

1. **Dado** o repositório, **Quando** o desenvolvedor consulta a documentação de organização, **Então**
   encontra, para a interface web e para o backend, onde fica cada tipo de elemento, o que é de uma
   área funcional, o que é compartilhado e quais dependências são permitidas e proibidas.
2. **Dado** o código existente, **Quando** é comparado com a documentação, **Então** as quatro áreas
   funcionais atuais seguem a organização descrita, sem arquivos fora dela nem pastas vazias para
   funções futuras.
3. **Dado** uma violação proposital de uma regra de dependência, **Quando** a verificação automatizada
   é executada, **Então** ela reprova e identifica o arquivo e a regra.
4. **Dado** os comportamentos entregues pela feature 001, **Quando** os testes são executados depois da
   reorganização, **Então** todos continuam comprovados, mudando somente o que este spec altera
   (idioma, aparência, armazenamento dos avisos e estado do armazenamento).
5. **Dado** um clone com as dependências instaladas, sem ambiente no ar, rede ou configuração local,
   **Quando** o comando de testes é executado, **Então** ele passa; e as verificações com armazenamento
   ou navegador reais rodam pelo comando próprio documentado, com dados sintéticos.
6. **Dado** a feature entregue, **Quando** a documentação é revisada, **Então** cada item de FR-030
   está atualizado e `docs/validacao-final.md` traz as pendências de FR-031 não marcadas.

---

### User Story 4 - Usar a interface em telas estreitas e largas (Priority: P2)

Como operador, quero usar todas as telas em celular, tablet ou computador, para consultar o estado e
parear sem rolar a página para os lados ou perder botões.

**Why this priority**: requisito de produto; corrigir depois que houver muitas telas custa mais.

**Independent Test**: em um navegador, percorrer estado, entrada de operador, QR code, alertas e
avisos nas larguras de 320, 768, 1280 e 1920 pontos, nos dois idiomas, com dados sintéticos.

**Acceptance Scenarios**:

1. **Dado** uma largura de 320 pontos, **Quando** qualquer tela ou estado existente é exibido, **Então**
   não há rolagem horizontal da página, nada fica cortado ou sobreposto e todos os controles podem ser
   acionados.
2. **Dado** o pareamento em curso em uma largura de 320 pontos, **Quando** o QR code é exibido, **Então**
   ele aparece inteiro, quadrado, com margem clara e ao menos 240 pontos de lado.
3. **Dado** uma largura de 320 pontos e avisos registrados, **Quando** o painel os exibe, **Então**
   tipo, último recebimento e quantidade continuam legíveis e associados ao respectivo cabeçalho.
4. **Dado** uma tela larga, **Quando** a interface é exibida, **Então** o conteúdo fica organizado com
   largura de leitura limitada, sem se esticar de ponta a ponta.
5. **Dado** o uso somente por teclado, **Quando** a pessoa percorre a interface, **Então** alcança e
   aciona todos os controles, inclusive a troca de idioma, em ordem coerente e com foco visível; cada
   controle tem nome no idioma ativo e os alertas são anunciados a tecnologias assistivas.
6. **Dado** uma largura abaixo de 768 pontos, **Quando** os controles de qualquer tela são medidos,
   **Então** 100% têm área acionável com ao menos 44 pontos de altura.

---

### User Story 5 - Ter aparência padronizada com cores configuráveis (Priority: P2)

Como desenvolvedor, quero que todas as telas usem os mesmos componentes visuais e cores definidas em um
único lugar, para mudar a identidade da plataforma sem caçar valores pelo código; como operador, quero
telas consistentes e legíveis.

**Why this priority**: requisito de produto e base das telas das próximas features.

**Independent Test**: trocar o valor de um token, reconstruir e percorrer as telas; inserir uma cor
fora dos tokens e executar a verificação.

**Acceptance Scenarios**:

1. **Dado** o tema padrão, **Quando** o desenvolvedor altera o valor de um token no único lugar de
   definição e reconstrói a aplicação, **Então** todos os elementos com aquele papel mudam em todas as
   telas, sem outra edição.
2. **Dado** uma cor escrita diretamente fora da definição dos tokens, **Quando** a verificação
   automatizada é executada, **Então** ela reprova e identifica o local.
3. **Dado** o tema padrão, **Quando** o contraste entre os pares de texto e fundo é verificado,
   **Então** todos atingem ao menos 4,5 para 1.
4. **Dado** as telas existentes, **Quando** são exibidas, **Então** botões, campos, alertas, tabela,
   estados e blocos de conteúdo têm a mesma aparência para o mesmo papel, e cada estado é comunicado
   também por texto, não só por cor.
5. **Dado** a interface em uso, **Quando** as chamadas feitas pelo navegador são inspecionadas,
   **Então** nenhum recurso visual (fontes, ícones, estilos ou imagens) é obtido de outro endereço que
   não a própria aplicação.

---

### Edge Cases

- Preferência de idioma guardada com valor desconhecido ou corrompido: é ignorada e vale a regra de
  primeiro acesso.
- Navegador que não permite guardar a preferência: a interface funciona e a troca de idioma vale
  enquanto a página estiver aberta.
- Backend devolve um código de erro, estado ou tipo que a interface não conhece: aparece uma mensagem
  genérica ou "desconhecido" no idioma ativo, nunca o valor cru nem uma tela em branco.
- Backend indisponível: integração e armazenamento aparecem como desconhecidos.
- Armazenamento lento ou sem resposta: a consulta de estado, a consulta de avisos e o recebimento de
  aviso respondem em até 4 segundos (as duas últimas com falha e não confirmação), sem fazer o backend
  parecer indisponível.
- Textos em espanhol mais longos que em inglês: não quebram o leiaute em 320 pontos.
- Alteração de tokens que prejudique o contraste: a verificação de contraste reprova.
- O QR code precisa continuar legível pelo celular com qualquer valor de token: o fundo da sua área é
  branco fixo.
- Registro antigo de avisos inexistente: a subida segue com contagem vazia.
- Registro antigo lido com sucesso, mas com conteúdo inválido ou fora do formato: nada é importado
  (como já era tratado na 001, a contagem começa vazia), a importação é dada como resolvida, o arquivo
  é preservado e a subida não falha nem registra seu conteúdo.
- Registro antigo existente que não pode ser lido: não é tratado como inválido; a preparação falha, a
  importação continua pendente e é repetida na próxima tentativa.
- Importação interrompida no meio: a subida seguinte a conclui sem perda e sem contagem dobrada.
- Armazenamento demora a ficar pronto na subida: o backend tenta novamente sem intervenção; se ficar
  pronto dentro do prazo de 3 minutos, a subida tem sucesso.
- Preparação que falha por causa permanente (credencial recusada, etapa com erro, versão mais nova): o
  backend responde como com o armazenamento indisponível, não lê nem grava nele e permanece não
  saudável até a causa ser corrigida.
- Resultado de gravação incerto (o armazenamento para de responder durante ela): o aviso não é
  confirmado e um reenvio pode contá-lo em dobro; é o único caso de duplicação aceito.
- Voltar para o código da feature 001 depois da atualização: o arquivo antigo preservado ainda permite
  ler os avisos anteriores à atualização; os registrados depois não retornam a ele.

## Requirements *(mandatory)*

### Functional Requirements

**Organização**

- **FR-001**: O repositório MUST documentar a organização interna da interface web e do backend: onde
  fica cada tipo de elemento, as áreas funcionais, o que é compartilhado, as dependências permitidas e
  proibidas, onde ficam os intermediários de serviços externos (hoje, a integração de WhatsApp) e os
  passos para acrescentar uma tela, uma operação, uma mensagem, uma cor e um dado persistido. Os passos
  de nova operação e de novo dado persistido MUST incluir proteção de acesso, validação de entrada,
  códigos estáveis de falha, log sem dados e, para dado persistido, a etapa de evolução da estrutura e
  a declaração na conferência de retenção.
- **FR-002**: O código existente das quatro áreas funcionais MUST seguir essa organização. A
  organização MUST NOT criar estrutura vazia ou abstrações para funções de features futuras.
- **FR-003**: No mínimo estas regras MUST ser verificadas automaticamente, com falha que identifique
  arquivo e regra: uma área funcional não usa partes internas de outra; o que é compartilhado não
  depende de área funcional; a interface web fala com o backend por um ponto único; no backend, somente
  a parte responsável pelo armazenamento o acessa e somente a parte responsável pela integração de
  WhatsApp a chama.
- **FR-004**: Os comportamentos da feature 001, inclusive acesso de operador, proteções, privacidade e
  tratamento de alertas, MUST permanecer, salvo as mudanças pedidas neste spec.

**Idiomas**

- **FR-005**: A interface web MUST estar disponível em inglês e em espanhol, e somente neles.
- **FR-006**: Todo texto visível ou anunciado pela interface web MUST vir do catálogo de mensagens do
  idioma ativo, inclusive título da página, rótulos, botões, estados, alertas, orientações, estados
  vazios, cabeçalhos, nomes dos tipos de aviso e descrições de imagens e de áreas. O nome do produto e
  o seletor de idiomas (cada idioma escrito no próprio idioma) não são traduzidos.
- **FR-007**: No primeiro acesso, o idioma MUST ser o da primeira preferência do navegador que seja
  inglês ou espanhol, considerando variantes regionais; sem nenhuma, inglês.
- **FR-008**: A pessoa MUST conseguir trocar o idioma em qualquer tela, com ou sem acesso de operador,
  sem recarregar nem perder o que está em andamento; a escolha MUST ser lembrada no mesmo navegador.
- **FR-009**: Datas, horas e números MUST seguir as convenções do idioma ativo, no fuso do navegador, e
  o idioma declarado pela página MUST acompanhar o ativo.
- **FR-010**: O backend MUST continuar comunicando estados e falhas por códigos e valores estáveis; a
  interface web MUST traduzi-los, com mensagem genérica para os desconhecidos.
- **FR-011**: O repositório MUST conter um glossário com um termo em inglês e um em espanhol para cada
  conceito exibido (no mínimo backend, integração de WhatsApp, armazenamento, operador, segredo de
  operador, sessão, pareamento, QR code, aviso e cada estado), e o mesmo conceito MUST usar esse termo
  em todas as mensagens, conferido por revisão antes do merge e na revisão humana de FR-031. A
  verificação automatizada MUST reprovar mensagem ausente ou vazia em um idioma e texto visível escrito
  fora do catálogo.

**Aparência e tema**

- **FR-012**: Todas as cores da interface web MUST vir de tokens nomeados por papel, definidos em um
  único lugar do repositório; alterar um valor ali e reconstruir MUST bastar para aplicá-lo em toda a
  interface. Cor escrita fora dessa definição MUST reprovar a verificação automatizada. A única
  exceção é o fundo branco da área do QR code, fixo e não configurável, declarado como tal.
- **FR-013**: O projeto MUST entregar um único tema, claro, cujos pares de texto e fundo atinjam
  contraste de ao menos 4,5 para 1, comprovado por verificação automatizada sobre os tokens.
- **FR-014**: As telas existentes MUST usar um conjunto comum de componentes visuais, construído com as
  ferramentas de interface exigidas em `docs/produto.md` (o plan as declara). Estados e erros MUST ser
  comunicados também por texto.
- **FR-015**: A interface web MUST obter todos os recursos da própria aplicação, sem recursos de
  terceiros em tempo de uso.

**Responsividade e uso**

- **FR-016**: Todas as telas e estados existentes MUST ser utilizáveis de 320 a 1920 pontos de largura,
  sem rolagem horizontal da página e sem conteúdo cortado ou sobreposto, nos dois idiomas.
- **FR-017**: O QR code MUST ser exibido inteiro, quadrado, escuro sobre o fundo branco fixo e com ao menos 240
  pontos de lado em qualquer largura suportada.
- **FR-018**: Todos os controles MUST ser operáveis por teclado, com foco visível e nome acessível no
  idioma ativo; em larguras abaixo de 768 pontos, a área acionável de cada controle MUST ter ao menos
  44 pontos de altura. Alertas MUST continuar sendo anunciados a tecnologias assistivas.

**Armazenamento da aplicação**

- **FR-019**: O backend MUST ter um armazenamento da aplicação, na tecnologia fixada na constitution,
  separado dos dados da integração de WhatsApp. O isolamento MUST valer nos dois sentidos, em ambiente
  novo ou atualizado da 001: a credencial usada pelo backend MUST NOT permitir ler, alterar, apagar ou
  mudar a estrutura de dados da integração, e a usada pela integração MUST NOT permitir o mesmo sobre
  os dados da aplicação. O backend MUST NOT receber a credencial da integração, nem o contrário. Única
  exceção: uma credencial administrativa, quando necessária para criar, preparar ou conferir o
  armazenamento, MAY alcançar os dados; ela MUST NOT ser entregue ao backend nem à integração em
  execução, e a documentação MUST declarar onde é usada.
- **FR-020**: Os novos segredos (a credencial do backend e, somente se necessária, a administrativa; no
  máximo dois) MUST ser itens obrigatórios da configuração local, com as mesmas regras dos demais
  segredos (exemplo fictício, recusa na subida, fora de versionamento, artefatos, navegador, respostas,
  logs e erros) e cobertos pela conferência de segredos (`pnpm check:secrets`). MUST ser possível
  trocá-los depois da primeira preparação por procedimento documentado que preserve dados e
  pareamento; um valor alterado sem o procedimento MUST NOT causar alteração ou perda de dados.
- **FR-021**: A estrutura do armazenamento MUST evoluir por etapas versionadas no repositório,
  aplicadas automaticamente na subida, uma única vez cada, na mesma ordem em qualquer ambiente. Uma
  etapa que falhe MUST NOT ficar aplicada pela metade nem apagar dados, e MUST fazer a subida falhar.
  Um armazenamento em versão mais nova que a do código MUST fazer a subida falhar sem alterá-lo.
- **FR-022**: Atualizar um ambiente da feature 001 MUST exigir somente preencher os novos itens de
  configuração e subir, sem limpeza de dados, sem comando manual no armazenamento e sem novo
  pareamento. Os dados da integração de WhatsApp MUST permanecer intactos.
- **FR-023**: O registro de avisos MUST passar a ser guardado no armazenamento da aplicação, contendo
  somente tipo (do mesmo conjunto fechado da 001), horário e quantidade. O registro existente em
  arquivo MUST ser importado exatamente uma vez, e o arquivo MUST NOT ser alterado nem apagado pela
  atualização (a limpeza completa continua apagando tudo). Arquivo inexistente ou com conteúdo
  inválido resolve a importação sem registros; falha ao ler um arquivo existente MUST NOT ser tratada
  assim e MUST manter a importação pendente.
- **FR-024**: Um aviso autenticado e válido só MUST ser confirmado como recebido depois de registrado;
  avisos simultâneos MUST ser contados sem perda nem duplicação. Sem registro, a resposta de não
  confirmação e a falha da consulta de avisos MUST sair em até 4 segundos. O backend MUST NOT guardar
  um aviso não confirmado para gravá-lo depois; só um resultado de gravação incerto pode fazer um
  reenvio contar em dobro.
- **FR-025**: A disponibilidade do armazenamento (disponível ou indisponível) MUST ser informada pela
  consulta pública de estado e mostrada na página, sem endereços, versões, credenciais ou dados. Com o
  backend sem resposta, aparece como desconhecida.
- **FR-026**: Com o armazenamento indisponível, inclusive depois de o backend reiniciar nessa condição,
  o backend MUST continuar respondendo, não condicionar a ele o acesso de operador, a sessão e o
  pareamento (que seguem dependendo somente do que já dependiam), sinalizar a falha na consulta de
  avisos e se recuperar em até 30 segundos depois de ele voltar, sem intervenção. O backend MUST NOT
  ficar saudável antes de ter preparado o armazenamento desde que iniciou; uma indisponibilidade
  posterior à preparação não muda sua saúde. A subida em que ele não ficar saudável MUST falhar em até
  3 minutos contados do fim da construção.
- **FR-027**: Parar o ambiente MUST preservar os dados do armazenamento e a limpeza completa MUST
  apagá-los. O armazenamento MUST NOT ficar acessível pela máquina hospedeira, pela rede, pelo
  navegador ou pela interface web, comprovado pela conferência de ambiente (`pnpm check:env`).
- **FR-028**: A conferência de retenção existente MUST passar a cobrir o armazenamento da aplicação e
  reprovar qualquer dado além do declarado em Key Entities (registro de aviso e versão da estrutura),
  indicando o local sem imprimir valores. Nenhum log, de nenhuma parte, MUST conter
  credenciais, instruções com valores ou dados armazenados.

**Verificação e documentação**

- **FR-029**: O comando de testes existente MUST continuar funcionando sem ambiente no ar, rede ou
  configuração local. Comportamentos que só se comprovam com armazenamento real ou navegador real
  (como evolução da estrutura, concorrência e leiaute) MUST ter verificação automatizada por comando
  documentado, incluída na sequência exigida antes de um PR, com dados sintéticos e sem segredos reais.
- **FR-030**: A documentação do repositório MUST ser atualizada no que esta feature mudar: configuração,
  comandos, desenho de comunicação (incluindo backend e armazenamento: direção, protocolo e
  autenticação), retenção, saúde e ordem de subida, instruções de atualização a partir da 001 e roteiro
  de pareamento com os textos da nova interface.
- **FR-031**: MUST ser registrados como itens pendentes em `docs/validacao-final.md`, sem bloquear a
  entrega: a revisão humana dos textos em espanhol e inglês (inclusive o glossário), a aparência em
  navegador e a meta da 001 de uma pessoa nova ir do clone ao ambiente saudável em até 15 minutos.

### Fora de Escopo

- Contas, usuários, login, administrador, papéis e isolamento de dados (003); os acessos de operador
  continuam como na 001.
- Conexões de WhatsApp por conta ou várias conexões (004).
- Conversas, contatos, mídias, grupos, resposta manual e retenção de mensagens (005).
- Agente de IA, tokens de IA e sua cifragem (006); OpenRouter, créditos e consumo (007).
- Novas páginas, menu de navegação e qualquer função que a interface ainda não tenha, além da troca de
  idioma e do estado do armazenamento.
- Outros idiomas, inclusive português, na interface; tradução de mensagens de terminal, logs e
  documentação.
- Tema escuro, vários temas, editor de cores e configuração visual por conta ou por ambiente; logotipo
  e identidade de marca.
- Acesso à interface a partir de outros aparelhos ou da rede (continua somente na própria máquina).
- Cópias de segurança, restauração, retorno automático de versão da estrutura do armazenamento,
  produção e verificação remota.
- Mudanças nos dados que a integração de WhatsApp retém.

### Key Entities *(include if feature involves data)*

- **Registro de aviso**: tipo (conjunto fechado), horário do último recebimento e quantidade; o total e
  o último recebimento geral derivam dele. Sem conteúdo nem dados de contato. Persistido no
  armazenamento da aplicação.
- **Versão da estrutura do armazenamento**: quais etapas de evolução já foram aplicadas, inclusive a
  importação única do registro antigo.
- **Preferência de idioma**: inglês ou espanhol, lembrada somente no navegador; não é dado pessoal nem
  vai para o backend.
- **Mensagem do catálogo**: identificador e texto em cada idioma.
- **Token de cor**: nome do papel e valor, em definição única.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% dos textos visíveis ou anunciados nas telas existentes aparecem no idioma ativo, nos
  dois idiomas, com zero mensagens ausentes, zero textos em outro idioma e zero divergências do
  glossário na revisão.
- **SC-002**: A troca de idioma exige no máximo 2 ações e vale em até 1 segundo, sem recarregar.
- **SC-003**: Nas larguras de 320, 768, 1280 e 1920 pontos, nos dois idiomas, há zero ocorrências de
  rolagem horizontal da página, conteúdo cortado ou controle inalcançável; abaixo de 768 pontos,
  100% dos controles têm ao menos 44 pontos de altura.
- **SC-004**: Mudar a cor de um papel exige editar 1 valor em 1 lugar; há zero cores fora da definição
  dos tokens, salvo a exceção do QR code, e 100% dos pares de texto e fundo do tema padrão atingem 4,5 para 1.
- **SC-005**: Na atualização de um ambiente da 001, zero dados são perdidos, zero novos pareamentos são
  exigidos e as ações do desenvolvedor se limitam a preencher no máximo 2 itens de configuração e
  executar a subida.
- **SC-006**: Com 100 avisos sintéticos enviados simultaneamente, a contagem aumenta exatamente 100; em
  10 ciclos de parar e subir, as contagens são preservadas nos 10.
- **SC-007**: Parado ou religado o armazenamento, a página reflete o novo estado em até 20 segundos;
  religado, o backend está recuperado e saudável em até 30 segundos; uma subida sem armazenamento
  preparável falha em até 3 minutos após a construção; consulta e recebimento de avisos nunca levam
  mais de 4 segundos para responder.
- **SC-008**: 100% das violações propositais (dependência proibida, cor fora dos tokens, mensagem
  ausente, texto fora do catálogo, dado não declarado no armazenamento) são reprovadas pela
  verificação correspondente.
- **SC-009**: Usando somente a documentação, quem não participou da feature indica corretamente onde
  criar tela, operação, mensagem, cor e dado persistido (5 de 5), verificável por revisão.
- **SC-010**: Zero segredos reais ou dados pessoais no repositório, nos artefatos construídos, no
  armazenamento da aplicação e nos logs; nenhuma chamada do navegador a endereço fora da aplicação.
- **SC-011**: As metas da 001 de subida seguinte em até 2 minutos (SC-003) e de mudança refletida no
  modo de desenvolvimento em até 10 segundos (SC-013) continuam atendidas, medidas com o ambiente no ar
  e registradas no PR. A meta de 15 minutos para uma pessoa nova (SC-001) depende de pessoa e fica
  pendente em `docs/validacao-final.md` (FR-031).
- **SC-012**: 100% das tentativas de acesso cruzado, com cada credencial em uso, são recusadas em
  ambiente novo e em ambiente atualizado da 001.

## Assumptions

- A pilha é restrição já dada: tecnologias de interface e backend e o banco na constitution (2.0.0), e
  as ferramentas de estilo e componentes em `docs/produto.md`. Como aplicá-las pertence ao plan.
- A decisão sobre organização e bibliotecas, adiada pela spec 001 (FR-022), é tomada agora, limitada ao
  que este spec exige (Princípio VI).
- A interface continua em uma única página, com uma moldura comum (nome do produto, troca de idioma e
  conteúdo); navegação entre páginas fica para a feature que precisar.
- Larguras são medidas em pontos independentes de densidade do navegador; navegadores considerados são
  as versões atuais dos principais navegadores. A responsividade é comprovada redimensionando o
  navegador, sem expor o ambiente à rede.
- A estrutura do armazenamento evolui somente para a frente; desfazer uma versão não é requisito.
- O ambiente é local e usado por um desenvolvedor; não há requisito de disponibilidade durante a
  atualização.
- Os valores numéricos (larguras, contraste, tamanhos e tempos) são metas do Product Owner, ajustáveis
  em features futuras.
- Verificações com WhatsApp real continuam pendentes em `docs/validacao-final.md`; esta feature usa
  somente dados sintéticos.

## Dependencies

- Feature 001-project-boilerplate (concluída): ambiente, comunicação, comandos, pareamento e painel.
- `.specify/memory/constitution.md` (2.0.0) e `docs/produto.md`.
- Download de componentes de terceiros na instalação e construção.
