# Feature Specification: Contas, login, administrador e isolamento de dados

**Feature Branch**: `feat/003-accounts-auth`

**Created**: 2026-12-05

**Status**: Draft

**Input**: User description: "Contas, login, administrador e isolamento de dados" (docs/roadmap.md,
003-accounts-auth; depende da 002)

## Contexto

Hoje (001 e 002) existe um único acesso, o de operador, comprovado por um segredo da configuração
local. Quem o conhece pareia o número, vê a sessão e os avisos e desconecta. Não há usuários.
`docs/produto.md` pede várias contas, cada pessoa com o próprio login e vendo somente os próprios
dados, e um administrador. Esta feature cria essa base antes que existam conversas e contatos.

## Clarifications

### Session 2026-12-05

Respondidas pelo Product Owner sem consulta ao humano e registradas em `docs/decisoes.md`.

- Q: Como nasce o primeiro administrador, sem segredo versionado? → A: Por um comando documentado,
  executado na máquina do ambiente, que pede o nome de acesso e a senha. O mesmo caminho redefine a
  senha do administrador esquecida. Motivo: quem controla a máquina já controla os dados; não cria
  segredo de configuração, tela de cadastro exposta nem dependência de e-mail.
- Q: O que acontece com o acesso de operador e o seu segredo? → A: Deixam de existir. Nenhum acesso à
  plataforma ocorre sem conta. O segredo de operador deixa de ser exigido; se continuar no arquivo de
  configuração de um ambiente atualizado, é ignorado. Motivo: um segredo compartilhado contornaria o
  isolamento (constitution II); ignorar o valor antigo evita quebrar a atualização.
- Q: De quem passam a ser a sessão de WhatsApp, o pareamento e os avisos existentes? → A: Da conta do
  administrador, a primeira criada. Somente ela os vê e opera. As demais contas ainda não têm
  WhatsApp; conexão por conta é a 004. Motivo: há um único número, pareado por quem administra o
  ambiente; é a opção sem perda de dados e sem antecipar a 004.
- Q: Como as outras contas são criadas e quantos administradores há? → A: Somente o administrador cria
  contas, com uma senha provisória que a pessoa troca no primeiro acesso. Não há cadastro público nem
  envio de e-mail. Há exatamente um administrador nesta feature. Motivo: ambiente local, sem serviço
  de e-mail (que poderia gerar gasto); um administrador torna a posse e a recuperação sem ambiguidade,
  e promover outros pode ser acrescentado depois.
- Q: O administrador vê dados de outras contas, e contas podem ser excluídas? → A: O administrador vê
  apenas o cadastro (nome de acesso, papel, estado e data de criação), não vê dados de outra conta nem
  entra como ela. Contas são desativadas e reativadas, nunca excluídas, nesta feature. Motivo:
  privacidade (constitution II); desativar é reversível e não perde dados.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Primeiro administrador e login (Priority: P1)

Quem administra o ambiente cria o administrador pela máquina, entra na interface com nome de acesso e
senha e sai quando terminar.

**Why this priority**: sem conta e login nada mais nesta feature existe.

**Independent Test**: em ambiente novo, rodar o comando documentado, entrar, usar e sair.

**Acceptance Scenarios**:

1. **Dado** um ambiente sem administrador e com armazenamento disponível, **Quando** a interface é aberta, **Então** ela mostra o
   estado da plataforma e informa que falta criar o administrador pelo comando documentado, sem
   oferecer cadastro pela web.
2. **Dado** um ambiente sem administrador, **Quando** o comando é executado com nome de acesso e senha
   válidos, **Então** a conta de administrador é criada e a senha não aparece no terminal.
3. **Dado** um administrador existente, **Quando** o comando de criação é executado de novo, **Então**
   ele falha com mensagem clara e nada é alterado.
4. **Dado** um nome de acesso ou senha fora das regras, **Quando** o comando é executado, **Então** ele
   informa a regra violada e não cria conta.
5. **Dado** uma conta ativa, **Quando** a pessoa informa as credenciais corretas, **Então** entra e vê a
   área da própria conta, identificada pelo nome de acesso.
6. **Dado** nome inexistente, senha errada ou conta desativada, **Quando** há tentativa de login,
   **Então** a resposta é a mesma "acesso negado", sem revelar qual foi o caso.
7. **Dado** 5 falhas seguidas para o mesmo nome em 15 minutos, **Quando** há nova tentativa nos 15
   minutos seguintes à quinta falha, mesmo com a senha certa, **Então** ela é recusada com aviso para
   tentar mais tarde, igual para nome existente ou não; tentativas durante o bloqueio não o prolongam;
   passado o prazo, a contagem recomeça e a senha certa entra. Um login bem-sucedido zera a contagem.
   **Dado** um nome sem falhas, **Quando** 20 tentativas com senha errada chegam ao mesmo tempo,
   **Então** no máximo 5 têm a senha conferida ("acesso negado") e as demais recebem "tentar mais
   tarde" sem conferência.
8. **Dado** uma pessoa autenticada, **Quando** sai, ou o acesso completa 8 horas, **Então** a próxima
   operação protegida é recusada e a interface volta ao login, sem manter dados da conta na tela.
9. **Dado** a senha do administrador esquecida ou a conta bloqueada por tentativas, **Quando** o
   comando de recuperação é executado na máquina, **Então** a nova senha vale, o bloqueio é removido,
   os acessos anteriores do administrador são encerrados e nenhum outro dado muda. A senha definida por
   comando, na criação ou na recuperação, não é provisória.
10. **Dado** o nome de acesso do administrador esquecido, **Quando** o comando de recuperação é
    executado na máquina, **Então** ele mostra o nome no terminal local antes de pedir a nova senha; se
    for interrompido nesse ponto, nada muda; o nome não aparece em log algum do ambiente.

---

### User Story 2 - Cada conta alcança somente o que é seu (Priority: P1)

O pareamento, a sessão e os avisos passam a pertencer à conta do administrador. Outra conta não os vê
nem opera, e quem não entrou não alcança nada protegido.

**Why this priority**: é o requisito de privacidade que precisa valer antes de haver conversas.

**Independent Test**: com um administrador e duas contas comuns sintéticas, repetir cada operação
protegida sem login, como conta comum e como administrador.

**Acceptance Scenarios**:

1. **Dado** o administrador autenticado, **Quando** abre a área de WhatsApp, **Então** consulta a
   sessão, pareia, vê o QR code, consulta os avisos e desconecta como o operador fazia.
2. **Dado** uma conta comum autenticada, **Quando** usa a interface, **Então** não vê sessão, QR code,
   avisos nem gestão de contas, e é informada de que o WhatsApp ainda não está disponível para a sua
   conta.
3. **Dado** uma conta comum autenticada, **Quando** pede diretamente ao backend a sessão, o QR code, o
   pareamento, a desconexão, os avisos ou qualquer operação de gestão de contas, **Então** o pedido é
   recusado, sem dado algum e sem efeito.
4. **Dado** nenhum login, ou um acesso inválido, expirado ou encerrado, **Quando** qualquer operação
   protegida é pedida, **Então** é recusada sem informação sobre dados ou contas.
5. **Dado** uma conta comum, **Quando** tenta consultar ou alterar outra conta, existente ou não,
   **Então** recebe a mesma recusa nos dois casos.
6. **Dado** o segredo de operador antigo, **Quando** é usado de qualquer forma, **Então** não concede
   acesso.
7. **Dado** um pedido que altera estado originado de outro site no navegador de uma pessoa autenticada,
   **Quando** chega ao backend, **Então** é recusado.
8. **Dado** duas contas usando o mesmo navegador em sequência, **Quando** a primeira sai e a segunda
   entra, **Então** nada da primeira é mostrado à segunda.

---

### User Story 3 - Atualizar o ambiente da 002 sem perder nada (Priority: P1)

Quem já tem o ambiente da 002, com número pareado e avisos contados, atualiza, cria o administrador e
encontra tudo como deixou.

**Why this priority**: perda de dados ou novo pareamento obrigatório é inaceitável.

**Independent Test**: subir a versão anterior com dados sintéticos, atualizar pelos passos
documentados e comparar.

**Acceptance Scenarios**:

1. **Dado** um ambiente da 002 com avisos registrados e sessão existente, **Quando** é atualizado e o
   administrador é criado, **Então** os mesmos avisos e a mesma sessão aparecem para ele, sem limpar
   volumes e sem novo pareamento.
2. **Dado** um arquivo de configuração da 002, ainda com o segredo de operador, **Quando** o ambiente
   atualizado sobe, **Então** sobe sem exigir edição desse arquivo e ignora o segredo.
3. **Dado** um ambiente atualizado ainda sem administrador, **Quando** chegam avisos, **Então** são
   contados e ficam disponíveis ao administrador quando ele for criado; enquanto isso ninguém os vê.
4. **Dado** uma falha na preparação do armazenamento durante a atualização, **Quando** a subida falha,
   **Então** os dados anteriores permanecem intactos e uma nova tentativa, resolvida a causa, conclui.

---

### User Story 4 - O administrador gerencia contas (Priority: P2)

O administrador cria contas, vê a lista, desativa, reativa e define nova senha provisória.

**Why this priority**: entrega o "várias contas" do produto.

**Independent Test**: administrador cria uma conta sintética, a pessoa entra, ele desativa, reativa e
redefine a senha.

**Acceptance Scenarios**:

1. **Dado** o administrador autenticado, **Quando** cria uma conta com nome de acesso livre e senha
   provisória válida, **Então** ela aparece na lista como ativa, com papel comum.
2. **Dado** um nome já usado, inclusive com outra combinação de maiúsculas ou em conta desativada,
   **Quando** tenta criar, **Então** é recusado com aviso de nome em uso.
3. **Dado** uma conta comum com acesso aberto, **Quando** o administrador a desativa, **Então** a
   próxima operação dela é recusada e novos logins são negados.
4. **Dado** uma conta desativada, **Quando** é reativada, **Então** volta a entrar com a senha que tinha,
   e acessos encerrados não voltam a valer.
5. **Dado** uma conta comum, **Quando** o administrador define nova senha provisória, **Então** a senha
   antiga deixa de valer, os acessos abertos são encerrados, o bloqueio por tentativas é removido e a
   troca é exigida no próximo login. Em conta desativada vale o mesmo, e ela continua desativada.
6. **Dado** a própria conta do administrador, **Quando** ele tenta desativá-la ou redefini-la como
   provisória pela gestão de contas, **Então** a operação não é permitida.

---

### User Story 5 - Cada pessoa controla a própria senha (Priority: P2)

A pessoa troca a senha provisória no primeiro acesso e pode trocar a senha quando quiser.

**Why this priority**: sem isso o administrador conheceria a senha em uso pelas pessoas.

**Independent Test**: entrar com senha provisória, trocar e entrar com a nova.

**Acceptance Scenarios**:

1. **Dado** uma conta com senha provisória, **Quando** entra, **Então** só consegue trocar a senha ou
   sair; qualquer outra operação protegida é recusada até a troca.
2. **Dado** uma pessoa autenticada, **Quando** informa a senha atual e uma nova válida e diferente,
   **Então** a nova passa a valer, o acesso em uso continua e os demais acessos da conta são
   encerrados.
3. **Dado** senha atual errada, nova senha fora das regras ou igual à atual, **Quando** tenta trocar,
   **Então** é recusado com o motivo e nada muda. Erros na senha atual contam para o mesmo limite do
   login; o acesso que comete o erro que atinge o limite é encerrado.
4. **Dado** um nome bloqueado (por falhas de login ou de outro acesso) e um acesso já aberto da conta,
   **Quando** ele tenta trocar a senha, mesmo informando a atual correta, **Então** recebe "tentar mais
   tarde", a senha não é conferida nem muda, o acesso continua aberto e o prazo não se prolonga.
5. **Dado** até 4 falhas contadas, **Quando** a troca é bem-sucedida, **Então** a contagem zera.

### Edge Cases

- **Armazenamento indisponível**: login, troca de senha, gestão de contas e toda operação protegida são
  recusados como "indisponível", nunca como senha errada e nunca liberando acesso sem conferir a
  conta. A interface continua abrindo e mostrando o estado público, no qual a existência do
  administrador aparece como desconhecida, nunca como "falta criar". Voltando o armazenamento, o uso é
  retomado sem reinício manual, em até 30 s. Isso substitui 002 FR-026 e, nesse ponto, 002 FR-004: o
  acesso, a sessão e o pareamento passam a depender do armazenamento. O restante de 002 FR-026
  (backend respondendo, recuperação e saúde) permanece.
- **Integração de WhatsApp indisponível**: login e gestão de contas funcionam; a área de WhatsApp
  informa a indisponibilidade como hoje.
- **Execuções simultâneas** do comando de criação, ou criações simultâneas do mesmo nome: apenas uma
  tem sucesso; nunca há dois administradores nem nomes repetidos.
- **Comando com o ambiente parado ou armazenamento não preparado**: falha com mensagem clara, sem
  efeito.
- **Comando de recuperação sem administrador**: falha e indica o comando de criação.
- **Comando interrompido** antes de concluir: nada é criado nem alterado.
- **Reinício do backend**: contas permanecem; pode ser exigido novo login e a contagem de tentativas
  pode recomeçar; um acesso encerrado ou expirado nunca volta a valer.
- **Vários acessos da mesma conta** (dois navegadores) são permitidos; sair encerra somente o atual.
- **Tentativas simultâneas** para o mesmo nome: valem US1.7 e FR-008; uma excedente recusada não
  inicia nem prolonga bloqueio, que só decorre de 5 falhas conferidas.
- **Resposta perdida na criação de conta**: repetir resulta em "nome em uso", sem conta duplicada.
- **Campos vazios ou longos demais** no login: recusados sem processamento além dos limites.

## Requirements *(mandatory)*

### Functional Requirements

**Contas e papéis**

- **FR-001**: Cada conta MUST ter nome de acesso único, senha, papel (administrador ou comum), estado
  (ativa ou desativada) e data de criação. Uma conta representa uma pessoa com um login.
- **FR-002**: O nome de acesso MUST ter de 3 a 32 caracteres entre letras sem acento, dígitos, ponto,
  hífen e sublinhado, sem diferenciar maiúsculas, e não muda depois de criado.
- **FR-003**: A senha, inclusive a provisória, MUST ter de 12 a 128 caracteres, quaisquer que sejam, e
  MUST NOT ser igual ao nome de acesso, sem diferenciar maiúsculas.
- **FR-004**: MUST existir exatamente um administrador depois da criação inicial; ele não pode ser
  desativado nem rebaixado, e contas comuns não podem ser promovidas.

**Primeiro administrador e recuperação**

- **FR-005**: MUST existir comandos documentados, executáveis somente na máquina do ambiente, para
  criar o primeiro administrador e para redefinir a senha dele. O de recuperação MUST mostrar o nome de
  acesso do administrador somente no terminal local em que foi executado, nunca em log. A senha MUST ser digitada sem eco,
  com confirmação (valores diferentes não alteram nada), e MUST NOT vir como argumento de linha de comando, do repositório ou de valor padrão. Os comandos MUST
  poder ser verificados automaticamente com dados sintéticos.
- **FR-006**: MUST NOT existir conta, senha ou segredo de acesso pré-definido em código, exemplo,
  imagem ou preparação do armazenamento, nem caminho pela web para criar o administrador.

**Login e acesso**

- **FR-007**: A pessoa MUST entrar com nome de acesso e senha e poder sair. O acesso MUST expirar em no
  máximo 8 horas e MUST NOT ser legível por código que rode na página.
- **FR-008**: A falha de login MUST ser indistinta entre nome inexistente, senha errada e conta
  desativada, e MUST haver o limite de tentativas das US1.7 e US5.3 a US5.5: por nome, somadas as
  falhas de login e de senha atual, no máximo 5 senhas são conferidas antes do bloqueio, inclusive com
  tentativas simultâneas (as ainda em conferência contam).
- **FR-009**: Sair, trocar a senha, redefinir a senha e desativar a conta MUST encerrar os acessos
  descritos nas histórias, com efeito já na operação seguinte.
- **FR-010**: Senha provisória MUST exigir troca antes de qualquer outro uso.

**Autorização e isolamento**

- **FR-011**: Toda operação MUST exigir login, exceto: abrir a interface, consultar o estado público
  da plataforma (o que já é público hoje e se há ou não administrador; sem dados de conta, de sessão ou
  de avisos; sem armazenamento, a existência do administrador é "desconhecida") e entrar. Também
  dispensa login a verificação de saúde interna (`/health/ready`), alcançável somente pela rede interna
  do ambiente. O recebimento de avisos continua autenticado pela origem, como hoje.
- **FR-012**: A verificação de identidade, papel e posse MUST ser feita pelo backend em cada pedido; o
  que a interface esconde não conta como proteção.
- **FR-013**: Todo dado de uma conta MUST ter dono e ser acessível somente por ele; na ausência de
  permissão explícita, o acesso é negado. O papel de administrador MUST NOT dar acesso a dados de
  outra conta.
- **FR-014**: A sessão de WhatsApp, o pareamento, o QR code, a desconexão e os registros de aviso,
  anteriores e novos, MUST pertencer à conta do administrador e ser acessíveis somente por ela.
- **FR-015**: O acesso de operador e o seu segredo MUST deixar de existir como forma de acesso e de
  configuração exigida. Substitui: 001 FR-024 e a exigência do segredo de operador em 001 FR-007; em
  001 FR-026 e FR-028, o "operador" passa a ser a conta do administrador; 001 SC-011 passa a valer para
  tentativas sem login dessa conta (e avisos não autenticados, como antes); 002 FR-004, quanto à
  permanência do acesso de operador; e 002 FR-026, quanto a acesso, sessão e pareamento sem
  armazenamento.
- **FR-016**: Pedidos que alteram estado originados de outros sites MUST ser recusados.

**Gestão de contas e senha**

- **FR-017**: O administrador MUST poder criar contas comuns com senha provisória informada por ele,
  listar contas (somente nome de acesso, papel, estado e data de criação), desativar, reativar e
  definir nova senha provisória, conforme a US4. Não há exclusão de conta nem login como outra conta.
- **FR-018**: Toda pessoa MUST poder trocar a própria senha informando a atual.

**Privacidade e segurança**

- **FR-019**: Senhas MUST ser guardadas de forma que não permita recuperá-las, e MUST NOT aparecer em
  respostas, mensagens de erro, logs, saída de comandos ou no armazenamento do navegador feito pela
  aplicação. Nomes de acesso e credenciais de sessão MUST NOT ser escritos em logs; a exibição pelo
  comando de recuperação no terminal local (FR-005) não é log. O controle de tentativas MUST NOT
  guardar de forma legível o nome digitado, exista ele ou não.
- **FR-020**: De cada pessoa MUST ser guardado somente o necessário: os dados de FR-001 e o controle
  de acessos e tentativas. Não se coleta e-mail, telefone nem nome civil. Nenhum desses dados sai do
  ambiente local. Acessos encerrados ou expirados e controles de tentativas MUST ser descartados em
  até 24 horas depois de perderem efeito; se nesse prazo o ambiente estiver parado ou o armazenamento
  fora, em até 5 minutos depois de voltarem. A documentação e a verificação de retenção MUST ser
  atualizadas para aceitar somente os dados declarados.
- **FR-021**: Testes, exemplos e documentação MUST usar somente contas sintéticas, e os testes
  automatizados MUST NOT depender de número real.

**Atualização, interface e documentação**

- **FR-022**: A atualização de um ambiente da 002 MUST preservar avisos, sessão, credenciais de
  infraestrutura e volumes, sem limpeza, novo pareamento ou edição obrigatória da configuração. Falha
  MUST NOT alterar os dados anteriores. Ambiente novo, a partir do clone, MUST subir saudável mesmo
  antes de haver administrador.
- **FR-023**: As telas e mensagens novas MUST cumprir as regras da 002: inglês e espanhol, tokens de
  cor, uso de 320 a 1920 pontos, teclado e contraste.
- **FR-024**: A documentação MUST descrever a criação e recuperação do administrador, a atualização a
  partir da 002 e o novo roteiro de pareamento com login. MUST atualizar: `README.md`, `.env.example`
  (sem o segredo de operador), `docs/organization.md`, `docs/glossary.md`, `docs/architecture.md`
  (quem pode chamar o quê e retenção) e `docs/whatsapp-pairing.md`.

### Fora de Escopo

- Conexão de WhatsApp por conta, vários números ou transferência de posse da sessão (004).
- Conversas, contatos, mídias e retenção (005); agente e tokens de IA (006); créditos, saldo e consumo,
  inclusive o lançamento pelo administrador (007).
- Cadastro público, convite ou recuperação por e-mail, login externo, segundo fator, vários
  administradores, vários usuários por conta, exclusão de conta, troca de nome de acesso, perfil e
  preferências guardadas na conta (o idioma continua lembrado no navegador).
- Exposição à rede, certificados, trilha de auditoria e revisão de endurecimento (008 e posteriores).

### Key Entities *(include if feature involves data)*

- **Conta**: nome de acesso, senha irrecuperável, papel, estado, indicação de senha provisória, data de
  criação.
- **Acesso**: vínculo temporário entre um navegador e uma conta, com início, validade e encerramento.
- **Controle de tentativas**: falhas recentes e prazo de bloqueio por nome tentado, identificado sem
  guardar o texto de forma legível.
- **Sessão de WhatsApp e registros de aviso**: já existentes; passam a ter como dona a conta do
  administrador.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Em ambiente já saudável, quem segue a documentação cria o administrador e faz o primeiro
  login em até 3 minutos. Medição com pessoa: pendência humana em `docs/validacao-final.md`, que não
  bloqueia o merge; o fluxo em si tem teste automatizado.
- **SC-002**: 100% das operações protegidas são recusadas sem login, e 100% das exclusivas do
  administrador ou do dono são recusadas a uma conta comum, com cada operação coberta por teste.
- **SC-003**: Na atualização a partir da 002 com dados sintéticos, 100% das contagens de avisos são
  preservadas e nenhum volume é apagado.
- **SC-004**: Busca por senhas sintéticas usadas nos testes em logs, respostas e saída dos comandos
  encontra 0 ocorrências, e nenhuma aparece legível no armazenamento. Nomes sintéticos digitados no
  login, inclusive inexistentes, têm 0 ocorrências legíveis no controle de tentativas e nos logs.
- **SC-005**: O administrador cria uma conta, e a pessoa entra e troca a senha provisória, em até 3
  minutos no total. Mesma forma de medição do SC-001.
- **SC-006**: Após desativação ou redefinição de senha, 0 operações são aceitas com os acessos
  anteriores.

## Assumptions

- O ambiente continua local, com a interface aberta somente na própria máquina; por isso não há segundo
  fator nem cadastro público, e o bloqueio por tentativas é a defesa contra adivinhação.
- Quem tem acesso à máquina e à configuração do ambiente é de confiança; não há proteção contra ele.
- Risco aceito: ao definir uma senha provisória, o administrador poderia entrar na conta antes da
  pessoa; ela percebe, pois precisa da provisória e a troca é obrigatória. Enquanto contas comuns não
  têm dados, não há conteúdo exposto; a 004 deve reavaliar.
- O mesmo risco vale para a redefinição de senha (US4.5) de uma conta já em uso: o administrador
  poderia entrar nela com a nova provisória e alcançar o que for dela; a pessoa percebe porque a senha
  antiga deixa de valer. Fica para a 004 reavaliar, antes de contas comuns terem dados.
- Prazos e limites (8 horas, 5 tentativas, 15 minutos, 12 caracteres) são os valores iniciais; o acesso
  de 8 horas mantém o do operador.
- Voltar da 003 para o código da 002 não é suportado (a preparação do armazenamento só avança, como
  decidido na 002); nenhum dado é apagado por isso.
- A 004 decidirá como a sessão existente se torna a conexão da conta do administrador.
- Verificações que dependem de número real (roteiro de pareamento com login, atualização de um ambiente
  com número pareado) vão para `docs/validacao-final.md` e não bloqueiam o merge; os textos novos em
  inglês e espanhol entram na revisão humana.
