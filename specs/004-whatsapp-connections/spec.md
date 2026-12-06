# Feature Specification: Conexão de WhatsApp por conta

**Feature Branch**: `feat/004-whatsapp-connections`

**Created**: 2026-12-05

**Status**: Draft

**Input**: User description: "Conexão por conta, uma por enquanto, modelo para várias"
(docs/roadmap.md, 004-whatsapp-connections; depende da 003)

## Contexto

Desde a 003 há várias contas, mas um único WhatsApp: a sessão, o QR code e os avisos são do
administrador, e as contas comuns não têm acesso. `docs/produto.md` pede um número por conta por
enquanto, várias conexões simultâneas na plataforma e um modelo que permita várias por conta. Esta
feature dá a cada conta a sua conexão, sem que o administrador perca a dele nem precise parear de novo.

Termos: **conexão** é o item da conta que reúne o WhatsApp dela e o respectivo registro de avisos;
**vínculo** é a ligação da conexão com um número, pareado ou em pareamento. Desconectar encerra o
vínculo; a conexão e o registro permanecem. A plataforma não controla o que a integração faz com um
pedido já recebido: por isso, neste spec, **vínculo** é sempre o **vigente**, aquele que a plataforma
reconhece como o da conexão: preservado da 003 ou criado por ela (desde o acionamento), e não
encerrado com confirmação, não vindo de criação abandonada nem substituído (FR-019). O que restar na integração fora disso é
**resíduo**. **Acionar** a integração é enviar-lhe uma chamada que altera (criar, reconectar ou obter
novo QR code, desconectar, remover); consultar estado não é acionar.

## Clarifications

### Session 2026-12-05

Respondidas pelo Product Owner sem consulta ao humano e registradas em `docs/decisoes.md`.

- Q: Quem tem conexão e quem a vê? → A: Toda conta, comum ou administrador, pode ter uma conexão, que
  somente ela vê e opera. O administrador não vê, opera nem lista conexões alheias, nem sabe se outra
  conta pareou. Motivo: privacidade (constitution II); mantém 003 FR-013 e FR-017.
- Q: Como fica o risco, aceito na 003, de o administrador definir uma senha provisória e entrar numa
  conta já em uso? → A: Definir nova senha provisória passa a encerrar antes o vínculo da conta; quem
  entrar com a nova senha não alcança o WhatsApp que estava ligado nem recebe nada dele, e ligar de novo
  exige o celular do número. O registro de avisos (tipo, horário, quantidade) é preservado e fica
  visível; isso é aceito nesta feature, e a 005 MUST resolver o acesso ao histórico anterior antes de
  guardar conversas ou conteúdo. Motivo: fecha o acesso ao WhatsApp vivo sem apagar dados; reversível
  (basta parear de novo); apagar o registro seria perda de dados.
- Q: O que a desativação de uma conta faz com a conexão? → A: Nada: o vínculo permanece, os avisos
  continuam contados e ninguém os vê até a reativação, que não exige novo pareamento. Motivo: desativar
  é reversível e não perde dados (003); nada além de tipo e horário é guardado. A 005 MUST reavaliar
  antes de guardar conteúdo.
- Q: Como a sessão existente vira a conexão do administrador? → A: A atualização a torna a conexão
  dele, com o vínculo e todo o registro de avisos anterior, sem novo pareamento nem ação da pessoa;
  avisos anteriores à criação do administrador também são dele. Motivo: há um só dono possível desde a
  003 e perda não é aceitável.
- Q: Há limite de conexões na plataforma, e o mesmo número pode estar em duas contas? → A: Uma conexão
  por conta, sem teto adicional na plataforma (só o administrador cria contas). O mesmo número em duas
  contas não é impedido: cada pareamento exige o celular, e as conexões são independentes. Motivo:
  impedir exigiria a aplicação guardar e comparar números; pode ser acrescentado depois.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Cada conta conecta o próprio WhatsApp (Priority: P1)

Uma pessoa entra, pareia o seu número, acompanha o estado e os avisos e desconecta quando quiser,
enquanto outras contas fazem o mesmo.

**Why this priority**: é a entrega da feature.

**Independent Test**: com três contas sintéticas (uma administradora) e integração simulada, cada uma
pareia, consulta, recebe avisos e desconecta.

**Acceptance Scenarios**:

1. **Dado** uma conta ativa com senha definitiva e sem vínculo, **Quando** abre a área de WhatsApp,
   **Então** vê "não conectado", o registro de avisos dela (vazio se nunca recebeu), a opção de
   parear e, antes de usá-la, a informação de privacidade de FR-009.
2. **Dado** essa conta, **Quando** pede o pareamento, **Então** recebe o QR code dela e, lido pelo
   celular, o estado passa a "conectado".
3. **Dado** uma conta conectada, **Quando** pede novo pareamento, **Então** é recusada e o vínculo não é
   substituído.
4. **Dado** uma conta com vínculo, **Quando** desconecta, **Então** o vínculo é encerrado, o registro de
   avisos permanece e ela pode parear de novo, na mesma conexão, o mesmo número ou outro.
5. **Dado** duas ou mais contas conectadas ao mesmo tempo, **Quando** chega um aviso para uma delas,
   **Então** somente o registro dela muda, em até 30 segundos.
6. **Dado** o vínculo de uma conta removido pelo celular ou perdido na integração, **Quando** ela
   consulta, **Então** vê "não conectado" e pode parear; as demais conexões não mudam.
7. **Dado** uma conta com senha provisória, **Quando** tenta qualquer operação de conexão, **Então** é
   recusada até trocar a senha.

---

### User Story 2 - Ninguém alcança a conexão de outra conta (Priority: P1)

Estado, QR code, avisos e ações de uma conexão são exclusivos da conta dona.

**Why this priority**: o QR code e a sessão dão acesso ao WhatsApp de uma pessoa.

**Independent Test**: com contas A, B e administrador, repetir cada operação de conexão tentando
alcançar a de outra e conferir que nada é devolvido nem alterado.

**Acceptance Scenarios**:

1. **Dado** A conectada e B sem vínculo, **Quando** B ou o administrador usam a área de WhatsApp,
   **Então** cada um vê somente o próprio estado, QR code e avisos.
2. **Dado** uma conta autenticada, **Quando** um pedido tenta indicar outra conta ou outra conexão, por
   qualquer meio, **Então** nada de outra conta é devolvido ou alterado, e a resposta não permite saber
   se a indicada existe, tem vínculo ou avisos.
3. **Dado** o administrador na gestão de contas, **Quando** lista contas, **Então** não há informação
   alguma sobre conexões.
4. **Dado** nenhum login ou um acesso inválido, expirado ou encerrado, **Quando** qualquer operação de
   conexão é pedida, **Então** é recusada sem dados e sem efeito.
5. **Dado** A com QR code na tela, **Quando** A sai (ou o acesso termina) e B entra no mesmo navegador,
   **Então** na tela de B nenhum QR code, estado, aviso ou alerta de A aparece, nem por resposta que
   chegue atrasada.
6. **Dado** um aviso com origem autenticada que não corresponde a conexão alguma, **Quando** chega,
   **Então** é recusado, não é contado para ninguém e nada dele é guardado.
7. **Dado** uma aba mostrando a conta A (com QR code ou conectada) e B, que entrou depois em outra aba
   do mesmo navegador, **Quando**, antes de a primeira aba perceber a troca, ela consulta estado ou
   avisos, renova o QR code sozinha, ou a pessoa nela pede para parear, desconectar, sair ou trocar a
   senha, **Então** nada de B é lido, alterado ou mostrado nessa aba, o vínculo, a senha e o acesso de B
   permanecem, e a aba descarta tudo de A antes de passar a refletir o acesso atual do navegador (B,
   identificada, ou o login). Sem ação alguma, isso ocorre em até 10 segundos com a aba visível e o
   acesso podendo ser conferido; nos demais casos, antes de a aba mostrar qualquer resposta nova.

---

### User Story 3 - Atualizar o ambiente da 003 sem perder nada (Priority: P1)

Quem já usa a 003 atualiza e o administrador encontra a sessão e os avisos como a conexão dele; as
contas continuam iguais.

**Why this priority**: perda de dados ou novo pareamento obrigatório é inaceitável.

**Independent Test**: subir a 003 com contas, sessão e avisos sintéticos, atualizar pelos passos
documentados e comparar.

**Acceptance Scenarios**:

1. **Dado** um ambiente da 003 com administrador, número pareado e avisos, **Quando** é atualizado,
   **Então** o administrador vê o mesmo estado e as mesmas contagens, sem parear de novo, e um aviso
   novo do vínculo existente continua sendo contado para ele.
2. **Dado** o mesmo ambiente com contas comuns, **Quando** atualizado, **Então** elas mantêm nome,
   senha e estado, começam sem vínculo e sem avisos, e podem parear.
3. **Dado** um ambiente sem administrador (inclusive vindo da 001 ou da 002) com sessão ou avisos,
   **Quando** é atualizado e o administrador é criado, **Então** tudo aparece na conexão dele, inclusive
   os avisos que chegaram nesse intervalo.
4. **Dado** uma atualização, **Quando** o ambiente sobe, **Então** não exige edição da configuração,
   limpeza de volumes nem ação manual sobre a sessão.
5. **Dado** uma falha na preparação durante a atualização, **Quando** a subida falha, **Então** sessão,
   avisos e contas ficam intactos e uma nova tentativa, resolvida a causa, conclui sem duplicar
   conexões nem avisos.
6. **Dado** a integração indisponível durante a atualização, **Quando** o backend atualizado prepara o
   armazenamento, **Então** a preparação conclui com contas e avisos preservados, o administrador vê
   "integração indisponível" e, voltando ela com a sessão mantida, o mesmo vínculo, sem novo
   pareamento.

---

### User Story 4 - Redefinição, desativação e troca de senha protegem a conexão (Priority: P1)

Atos sobre a conta não podem entregar o WhatsApp de uma pessoa a quem passa a ter a senha, nem valer
depois que o acesso que os pediu foi encerrado.

**Why this priority**: fecha o risco deixado pela 003 antes de contas comuns terem dados.

**Independent Test**: com conta comum conectada (simulada), redefinir a senha, desativar, reativar e
intercalar essas operações com pareamento e troca de senha em andamento.

**Acceptance Scenarios**:

1. **Dado** uma conta comum com vínculo, **Quando** o administrador define nova senha provisória,
   **Então** o vínculo é encerrado, valem os efeitos da 003 (senha, acessos, bloqueio, troca
   obrigatória) e, após a troca, a pessoa vê "não conectado" e o registro de avisos preservado.
2. **Dado** o administrador na gestão de contas, **Quando** vai redefinir a senha de qualquer conta
   comum, **Então**, antes de confirmar, é avisado de que isso desconecta o WhatsApp dela; o aviso, o
   sucesso e as recusas são iguais para conta com e sem vínculo.
3. **Dado** a integração de WhatsApp indisponível, **Quando** o administrador tenta redefinir a senha
   de qualquer conta comum, **Então** é recusado como integração indisponível, senha, acessos e
   bloqueio não mudam e a plataforma não dá vínculo algum por encerrado; desativar e reativar continuam
   funcionando.
4. **Dado** um pedido de pareamento da conta ainda em andamento (inclusive retido na integração),
   **Quando** a redefinição conclui (depois de o pedido receber resposta ou ser abandonado), **Então** a
   conta não tem vínculo, nenhum passa a ter por pedidos de acessos anteriores, nenhum QR code anterior
   liga número algum à conta (FR-019) e o acesso encerrado não recebe QR code.
5. **Dado** uma conta conectada, **Quando** é desativada e depois reativada, **Então** o vínculo é o
   mesmo, os avisos do intervalo estão contados e não há novo pareamento.
6. **Dado** uma troca da própria senha em conferência, **Quando**, antes de ser gravada, o acesso que a
   pediu deixa de valer (conta desativada, mesmo que já reativada; saída; expiração; redefinição ou
   recuperação), **Então** a troca é recusada como não autorizado, a senha não muda e nenhum outro
   acesso, inclusive aberto depois, é encerrado por ela.
7. **Dado** um pedido de pareamento que já acionou a integração (resposta retida), **Quando** o acesso
   que o pediu deixa de valer por motivo que não a redefinição (que segue US4.4) e a integração responde
   no prazo, **Então** a resposta é não autorizado, sem QR code, e o vínculo em andamento fica na mesma
   conta, que um acesso válido retoma ou desconecta. Com um pedido de desconexão na mesma situação, a
   desconexão permanece e a resposta é não autorizado.
8. **Dado** uma pessoa que troca a própria senha, ou o administrador recuperado por comando na máquina,
   **Quando** a operação conclui, **Então** a conexão não muda.
9. **Dado** uma conta comum com vínculo, **Quando** uma redefinição é recusada por falta de autorização,
   conta inexistente, alvo protegido, senha fora das regras ou armazenamento indisponível, ou o
   administrador não a confirma, **Então** a integração não é acionada e vínculo, senha, acessos e
   bloqueio não mudam.
10. **Dado** um pedido de parear, desconectar ou redefinir aguardando, ainda sem acionar a integração,
    **Quando** o acesso que o pediu deixa de valer (saída, expiração, desativação mesmo seguida de
    reativação, redefinição ou recuperação), **Então** é recusado como não autorizado, a integração não
    é acionada por ele e o vínculo não muda.
11. **Dado** um pedido antigo de parear ou desconectar retido, antes ou depois de acionar a integração,
    **Quando** o acesso dele termina, um acesso novo da conta pede o pareamento (que pode aguardar a
    resposta ou o prazo do antigo), esse pareamento é aceito e o antigo é liberado, **Então** o vínculo
    novo existe e o antigo não o altera.
12. **Dado** uma conta desativada com vínculo, **Quando** o administrador define nova senha provisória,
    **Então** o vínculo é encerrado, a conta continua desativada e o registro de avisos é preservado.
13. **Dado** um pareamento que criava um vínculo e não teve resposta no prazo (ou o backend reiniciou),
    **Quando** a conta pareia de novo e depois a integração executa o pedido antigo, **Então** o vínculo
    novo fica intacto, o antigo não aparece como estado nem entrega QR code, os avisos dele são recusados
    sem registro e a plataforma pede a remoção dele.
14. **Dado** uma desconexão sem resposta no prazo e a integração ainda mostrando o vínculo conectado,
    **Quando** a conta pede pareamento, **Então** é recusado como já conectado; e **Quando** a integração
    executa a desconexão depois, **Então** a conta vê "não conectado" e pode parear.
15. **Dado** uma desconexão sem resposta no prazo e o vínculo não conectado, **Quando** a conta pareia e
    só depois a integração executa a desconexão antiga, **Então** o vínculo novo fica intacto.
16. **Dado** uma redefinição cujo encerramento não tem resposta no prazo, **Quando** o prazo vence,
    **Então** é recusada como integração indisponível, sem mudar senha, acessos ou bloqueio; a execução
    atrasada só pode encerrar aquele vínculo, e repetir a redefinição com a integração respondendo
    conclui.
17. **Dado** uma redefinição concluída depois de um pareamento abandonado, **Quando** a integração
    executa o pedido antigo, **Então** a conta continua sem vínculo e nenhum aviso dele é contado.

### Edge Cases

- **Pedidos simultâneos de pareamento da mesma conta** (dois navegadores): resulta no máximo um vínculo.
- **Pareamento e desconexão simultâneos da mesma conta**: com resposta no prazo, produzem o efeito de
  uma das duas ordens; sem resposta, vale FR-019.
- **Contas simultâneas**: cada uma recebe o próprio QR code; com a operação de A retida na integração,
  consulta, pareamento e desconexão de B concluem sem esperar por ela.
- **Avisos simultâneos** de várias conexões: todos os confirmados são contados na conexão certa.
- **Falha no meio de um pareamento** (armazenamento, integração ou reinício do backend): o que não for
  vínculo da conta é resíduo (FR-019); a conta não fica travada e, com tudo respondendo, consegue parear
  ou desconectar.
- **Estado público com muitas, uma ou nenhuma conexão**: é o mesmo.
- **Armazenamento indisponível**: valem as regras da 003: operações de conexão são recusadas como
  indisponível, avisos não são confirmados, e o uso volta sozinho em até 30 s.
- **Integração indisponível**: login, gestão (exceto redefinir senha) e consulta de avisos funcionam;
  o estado aparece como integração indisponível; parear e desconectar respondem indisponível, sem marcar
  como feito. A plataforma não encerra nem substitui vínculo por causa disso; os que a integração
  mantiver voltam sem novo pareamento (efeito atrasado de pedido já enviado: FR-019).
- **Redefinição interrompida** depois de encerrar o vínculo (por exemplo, o armazenamento cai): o
  administrador recebe falha; a senha pode não ter mudado, o vínculo permanece encerrado e repetir a
  redefinição conclui. Nunca ocorre o inverso: senha redefinida e conta ainda com vínculo.
- **Integração sem resposta no prazo ou desconexão com resposta perdida**: o pedido é abandonado e
  responde indisponível; depois, criação abandonada aparece como "não conectado", renovação mantém o
  vínculo, e desconexão mostra o que a integração informar; repetir é seguro (FR-019).
- **QR code expirado ou não lido**: como hoje, um novo fica disponível sem reiniciar o ambiente.
- **QR code exibido antes de sair ou de a conta ser desativada** e lido depois: o vínculo pode se
  completar, só com o celular de quem leu; pertence à mesma conta e não é visível a mais ninguém.
- **Avisos atrasados** de vínculo já encerrado, abandonado ou substituído são recusados sem registro;
  o registro já contado permanece. Avisos perdidos com o backend fora não são recuperados, como hoje.

## Requirements *(mandatory)*

### Functional Requirements

**Conexão e dono**

- **FR-001**: Cada conexão MUST ser um item próprio, com identificação própria e exatamente uma conta
  dona; vínculo e avisos pertencem a ela, nunca à plataforma como um todo. A dona não muda. Única
  exceção: enquanto não houver administrador, sessão e avisos existentes ou recebidos ainda não têm
  conta dona, ficam reservados à conexão dele e ninguém os vê.
- **FR-002**: Cada conta MUST ter no máximo uma conexão, inclusive sob pedidos simultâneos. O limite
  MUST ser uma regra sobre o modelo: admitir depois várias por conta MUST NOT exigir novo pareamento nem
  mudar a quem pertencem vínculos e avisos. Esta feature MUST NOT oferecer criar, nomear ou escolher
  uma segunda conexão.
- **FR-003**: A plataforma MUST manter vínculos de várias contas ao mesmo tempo, e operação lenta ou
  falha em uma conexão MUST NOT bloquear ou alterar as outras.
- **FR-004**: Toda conta ativa com senha definitiva MUST poder parear, consultar o estado, ver o QR
  code, consultar os avisos e desconectar a própria conexão, conforme a US1. Uma sessão conectada MUST
  NOT ser substituída sem desconexão.

**Isolamento e privacidade**

- **FR-005**: O backend MUST determinar a conexão pelo acesso autenticado e conferir a posse em cada
  pedido; o papel de administrador MUST NOT dar acesso a conexão alheia, nem à informação de que ela
  existe ou tem vínculo. Única exceção, aceita nesta feature: o registro de avisos de uma conta cuja
  senha o administrador redefine fica visível a quem entrar com a senha por ele definida (ver
  Assumptions).
- **FR-006**: O QR code MUST ser entregue somente à dona, por um acesso ainda válido no momento da
  entrega; a interface MUST descartar QR code, estado, avisos e alertas ao sair, perder o acesso ou
  trocar de conta. Pedido feito por uma tela que mostra uma conta MUST NOT ler nem alterar nada de outra
  conta, ainda que o navegador já tenha o acesso dessa outra (outra aba), e a tela MUST NOT exibir nela
  resposta com dados de outra conta. Vale para todo pedido feito em área de conta, automático ou não, e
  quem garante a recusa não pode depender de a tela já ter percebido a troca.
- **FR-007**: Cada aviso aceito MUST ser atribuído a exatamente uma conexão. Continuam valendo origem
  autenticada e formato validado (001 FR-025); somente avisos de um vínculo (vigente) são aceitos, e os
  demais, inclusive sem conexão correspondente, MUST ser recusados sem registro.
- **FR-008**: Identificadores de conexão visíveis em logs, endereços ou na integração MUST NOT derivar
  de nome de acesso, número ou outro dado pessoal. QR code, números, nomes e conteúdo continuam fora de
  logs e do armazenamento da aplicação, que guarda dos avisos somente tipo, horário e quantidade.
- **FR-009**: Antes de parear, a interface MUST informar que: as mensagens do número passam a chegar a
  este ambiente; esta versão não as mostra nem guarda o conteúdo; quem administra a máquina tem acesso
  técnico aos dados locais da sessão; redefinir a senha desconecta o WhatsApp; o registro de avisos fica
  visível a quem entrar com a nova senha; desativar a conta mantém o recebimento e o registro; e o
  dispositivo pode ser removido a qualquer momento pelo celular.

**Atos sobre a conta**

- **FR-010**: Definir nova senha provisória MUST encerrar o vínculo da conta, inclusive em andamento,
  antes de a senha mudar, com o mesmo efeito de desconectar, e MUST preservar o registro de avisos. Para
  qualquer conta comum, a redefinição MUST exigir que a integração confirme o encerramento do vínculo
  ou, não havendo vínculo, que esteja respondendo; sem isso no prazo, é recusada sem mudar senha, acessos
  ou bloqueio (encerramento já enviado segue FR-019). Remover resíduo não é condição. Concluída a
  redefinição, a conta MUST NOT ter vínculo algum, nem passar a ter por pedido feito com acesso que ela encerrou, inclusive pedido simultâneo ou acesso
  aberto enquanto ela corria. A interface de gestão MUST avisar, igualmente para toda conta, que
  redefinir desconecta o WhatsApp dela, e só agir após a confirmação. Toda recusa determinável antes de
  agir (acesso ou papel sem autorização, conta inexistente, alvo protegido, senha fora das regras,
  armazenamento indisponível) MUST NOT encerrar vínculo nem mudar nada. O sucesso e as recusas da
  redefinição, vistos pelo administrador, MUST ser iguais para conta com e sem vínculo.
- **FR-011**: Desativar, reativar, trocar a própria senha, sair, expirar o acesso e recuperar o
  administrador MUST NOT encerrar vínculo nem apagar registro de avisos. Para encerrar em definitivo o
  vínculo de uma conta desativada, o administrador redefine a senha dela (FR-010; ela continua
  desativada) ou quem tem o número remove o dispositivo pelo celular.
- **FR-012**: A troca da própria senha e a gravação da nova senha provisória na redefinição MUST valer
  somente se o acesso que as pediu ainda estiver válido no momento da gravação (na redefinição, vínculo
  já encerrado permanece encerrado). Um acesso encerrado por qualquer motivo MUST NOT voltar a produzir
  efeito, mesmo que a conta tenha sido reativada.
- **FR-018**: Para parear (inclusive renovar o QR code), desconectar e o encerramento feito pela
  redefinição:
  (a) se o acesso deixa de valer antes do primeiro acionamento da integração, inclusive enquanto o pedido
  espera outra operação, ele é recusado como não autorizado e a integração não é acionada;
  (b) se deixa de valer depois, a plataforma não desfaz o já feito. Uma desconexão ou encerramento
  iniciado segue até a última etapa, salvo falha (FR-019); um pareamento não ganha etapas novas e, tendo
  resposta no prazo, fica como vínculo em andamento da mesma conta, que um acesso válido retoma ou
  desconecta (na redefinição, FR-010 o encerra). A resposta ao acesso encerrado é não autorizado, sem QR
  code; na redefinição, a senha não é gravada (FR-012);
  (c) um pedido cujo acesso terminou ou que foi abandonado MUST NOT alterar vínculo criado depois dele.
  Enquanto um acionamento aguarda resposta no prazo, outra operação da mesma conexão não aciona a
  integração: espera a resposta ou o abandono.
- **FR-019**: Um acionamento sem confirmação do resultado (prazo vencido, ligação perdida, resposta de
  falha ou reinício do backend) torna o pedido **abandonado**; pedido ainda não enviado quando o backend
  reinicia nunca é enviado. Todo prazo MUST ser finito, e nenhum pedido MUST manter a conexão ocupada
  por mais de 60 segundos. Como a integração ainda pode executar o pedido depois, a plataforma MUST
  garantir, em qualquer momento posterior, inclusive após reinício:
  (a) a execução atrasada não altera nem remove vínculo criado depois do abandono;
  (b) criação abandonada nunca passa a ser vínculo da conta: nada dela aparece como estado, entrega QR
  code ou tem avisos aceitos;
  (c) desconexão abandonada deixa o vínculo visado como o da conta (estado informado pela integração,
  avisos aceitos) até a integração confirmar o fim ou um novo pareamento o substituir, o que só é aceito
  se ela não o mostrar conectado; a execução atrasada atinge no máximo o vínculo visado;
  (d) a plataforma MUST pedir a remoção do resíduo que identificar como seu, ao receber aviso dele e em
  conferências com intervalo de até 5 minutos enquanto ela e a integração respondem, sem bloquear a
  conta e sem nunca remover um vínculo vigente. Quando a remoção se conclui não é garantido.
  Como a distinção entre vínculos é feita é assunto do plano, sem exigir novo pareamento do vínculo
  preservado da 003.

**Atualização, interface e documentação**

- **FR-013**: A atualização de um ambiente da 003 MUST concluir mesmo com a integração indisponível, sem
  tomar a indisponibilidade como ausência de vínculo, e MUST transformar a sessão existente e todo o
  registro de avisos na conexão do administrador, conforme a US3, preservando contas, avisos, sessão,
  credenciais e volumes, sem novo pareamento nem edição obrigatória da configuração. Enquanto não houver
  administrador, vale a exceção de FR-001. Falha MUST NOT alterar os dados anteriores. Ambiente novo
  MUST subir saudável sem conexão alguma.
- **FR-014**: A saúde e o estado público da plataforma MUST NOT depender de haver conexões nem revelar
  quantas existem ou o estado delas.
- **FR-015**: Telas e mensagens novas MUST cumprir as regras da 002 (inglês e espanhol, tokens de cor,
  320 a 1920 pontos, teclado e contraste). A mensagem de que o WhatsApp não está disponível para contas
  comuns deixa de existir.
- **FR-016**: Testes e exemplos MUST usar somente dados sintéticos e integração simulada. A verificação
  de retenção MUST cobrir várias conexões e continuar reprovando dado não declarado.
- **FR-017**: MUST atualizar: `README.md`, `docs/architecture.md` (quem pode chamar o quê, atribuição
  dos avisos, retenção por conexão e de resíduo), `docs/organization.md`, `docs/glossary.md` (conexão e vínculo),
  `docs/whatsapp-pairing.md` (pareamento por conta, duas contas, aviso de privacidade, efeito da
  redefinição) e `docs/validacao-final.md` (pendências humanas abaixo, sem marcá-las). `.env.example`
  muda somente se a configuração mudar, sem item novo obrigatório para quem atualiza.

### Substituições de requisitos anteriores

| Anterior | O que muda |
|---|---|
| 001 FR-023, "um único número por vez" | um por conta, vários na plataforma (FR-002, FR-003) |
| 001 FR-024, FR-026, FR-028 (operador, depois administrador) | passam a valer para a conta dona da conexão |
| 003 FR-014 | sessão, QR code e avisos deixam de ser exclusivos do administrador; os existentes continuam dele (FR-013) |
| 003 US2.1 a US2.3 | contas comuns operam a própria conexão e não veem a de ninguém; gestão de contas segue exclusiva do administrador |
| 003 FR-009, FR-017 e US4.5 | redefinir senha também encerra o vínculo e passa a depender da integração (FR-010) |
| 003 caso de borda "integração indisponível: gestão de contas funciona" | vale para tudo na gestão, exceto redefinir senha |
| 003 FR-009 e US5.2 | troca de senha não conclui com acesso já encerrado (FR-012) |
| 003 US2.8 | o isolamento no mesmo navegador vale também entre abas abertas (FR-006) |
| 001 FR-025 e FR-026, avisos recebidos | só contam os de vínculo vigente (FR-007, FR-019) |
| 003 Assumptions, riscos da senha provisória | reavaliados nesta feature (FR-010 e Assumptions) |

003 FR-013 (dado com dono, negação por padrão) permanece e se aplica a cada conexão.

### Fora de Escopo

- Mais de uma conexão por conta, nomes de conexão, transferência de posse ou compartilhamento.
- Mensagens, mídias, contatos, conversas, grupos, resposta e retenção (005); agente e tokens (006);
  créditos (007).
- Administrador ver ou desconectar conexões alheias; exclusão de conta, de conexão ou do registro de
  avisos; unicidade de número entre contas; limites por máquina; revisão de endurecimento (008).

### Key Entities *(include if feature involves data)*

- **Conta**: como na 003.
- **Conexão de WhatsApp**: identificação própria e conta dona; hoje no máximo uma por conta. A do
  administrador herda a sessão e os avisos existentes.
- **Vínculo**: ligação da conexão com um número; estados não conectado, conectando e conectado,
  informados pela integração para o vínculo vigente.
- **Registro de aviso**: tipo, horário e quantidade, pertencente a uma conexão.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Com ao menos 3 contas conectadas ao mesmo tempo (integração simulada), 100% dos avisos
  sintéticos confirmados aparecem somente na conta certa.
- **SC-002**: 100% das operações de conexão têm teste de recusa sem login e de isolamento entre duas
  contas comuns e o administrador, com 0 ocorrências de dado de outra conta.
- **SC-003**: Na atualização a partir da 003 com dados sintéticos, 100% das contas e das contagens de
  avisos são preservadas, nenhum volume é apagado e nenhum pedido de novo pareamento ocorre.
- **SC-004**: Cada cenário de simultaneidade (US2.7, para parear, renovar o QR code, desconectar e
  consultar; US4.4, US4.6, US4.7, US4.10, US4.11 e os dos casos de borda) e de efeito atrasado (US4.13 a
  US4.17: integração simulada que executa parear, desconectar e o encerramento da redefinição depois do
  prazo; US4.13 também com reinício do backend) tem teste que força a intercalação, sem depender de
  sorte, e passa em 100% das execuções.
- **SC-005**: Depois de uma redefinição de senha concluída, a conta tem 0 vínculos, e execução atrasada
  na integração de pedido anterior não muda isso.
- **SC-006**: Busca em logs, no armazenamento da aplicação e em respostas a outras contas encontra 0
  ocorrências dos QR codes, números e conteúdos sintéticos dos testes.
- **SC-007**: Uma pessoa com conta pronta pareia o próprio número em até 3 minutos. Medição com pessoa e
  número reais: pendência humana.

## Assumptions

- Ambiente local; quem controla a máquina é de confiança e alcança tecnicamente os dados da integração
  (como na 003). O isolamento vale entre contas, pela plataforma.
- Risco aceito: quem define a senha provisória pode entrar na conta e ver o registro de avisos anterior
  (tipos, horários e quantidades, sem número nem conteúdo). A pessoa percebe porque a senha antiga deixa
  de valer e o WhatsApp fica desconectado. A 005 MUST resolver isto antes de guardar conversas.
- Risco residual aceito, pois a plataforma não cancela o que a integração já recebeu: resíduo pode
  existir nela por tempo não garantido (sem resposta ou recusando a remoção), retendo os mesmos dados de
  um vínculo; um QR code antes entregue de um vínculo substituído, se lido nesse intervalo, pode fazer o
  aparelho constar como conectado no celular, sem ligar o número a conta alguma na plataforma; e um
  vínculo cuja desconexão foi pedida sem resposta pode cair mais tarde. A pessoa pode remover o
  dispositivo pelo celular.
- Em conta nova não há dado algum antes do primeiro acesso: com senha provisória não se pareia.
- Encerrar o vínculo tem o alcance da desconexão atual; a retirada do dispositivo da lista no celular
  depende de o WhatsApp ser alcançado, e a pessoa sempre pode removê-lo pelo aparelho.
- Cada vínculo faz a integração reter, para o respectivo número, os mesmos dados hoje retidos para o
  número único, inclusive identificadores de contatos; a limpeza completa apaga os de todas as contas.
- Voltar ao código da 003 depois da atualização não é suportado; nenhum dado é apagado por isso.
- Pendências humanas, que não bloqueiam o merge: parear dois números reais em duas contas e conferir o
  isolamento; atualizar um ambiente da 003 pareado sem novo pareamento; redefinir a senha de uma conta
  pareada e conferir no celular o dispositivo removido; revisar textos novos em inglês e espanhol.
