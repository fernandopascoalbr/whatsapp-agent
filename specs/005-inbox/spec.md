# Feature Specification: Caixa de entrada

**Feature Branch**: `feat/005-inbox`

**Created**: 2026-12-06

**Status**: Draft

**Input**: "Conversas, contatos, mídias, grupos para leitura, resposta manual e retenção"
(docs/roadmap.md, 005-inbox; depende da 004), com a obrigação herdada da 004: proteger o histórico
contra senha definida pelo administrador e reavaliar a coleta em conta desativada.

## Contexto

Até a 004 a plataforma só conta avisos (tipo, horário, quantidade); nenhuma mensagem é guardada
(`docs/architecture.md`, "Retenção"). Esta é a primeira feature que **guarda conteúdo**: a conta passa
a ver as próprias conversas, contatos e imagens, a responder à mão e a controlar por quanto tempo a
plataforma guarda tudo isso. Por ser conteúdo de terceiros (quem escreve não é usuário), o spec
prioriza privacidade (constitution II) sobre conveniência.

Termos (além dos da 004): **caixa de entrada** é o conjunto de conversas, contatos e mídias de uma
conexão. **Conversa** é individual (uma pessoa) ou de grupo. **Mensagem** tem origem: recebida, enviada
pelo celular ou enviada pela plataforma por uma pessoa (o agente de IA da 006 será outra origem, não
implementada aqui). **Selar** é tornar o conteúdo já guardado ilegível a todos pela plataforma, sem
apagá-lo antes do prazo de retenção. **Coleta** é guardar o conteúdo de mensagens que chegam.

Fora das mensagens, nada muda: a Evolution continua sem gravar mensagens, contatos ou chats
(`DATABASE_SAVE_*` desligados); a cópia guardada é só a da plataforma, no armazenamento da aplicação.

## Clarifications

### Session 2026-12-06

- Q: Como o histórico fica protegido contra senha provisória definida pelo administrador? → A: Redefinir
  a senha de uma conta sela todo o conteúdo já guardado (conversas, contatos, imagens): ninguém o lê
  pela plataforma, nem com a nova senha. Nada é apagado na hora; o conteúdo selado sai no prazo normal
  de retenção. A nova sessão começa com a caixa de entrada vazia. A pessoa vê um aviso de que houve
  redefinição. Motivo: não depende de a pessoa agir, não apaga dados fora do prazo já aceito (perda
  de dados evitada) e não revela se havia conteúdo.
- Q: E a obrigação de o histórico de avisos ficar visível a quem define a provisória? → A: Mantida a
  decisão da 004: avisos (tipo, horário, quantidade, sem número nem conteúdo) não são selados e ficam
  visíveis com a nova senha. Motivo: sem dado pessoal; a visibilidade ajuda a pessoa a perceber o
  que houve.
- Q: Coleta em conta desativada? → A: Conta desativada não tem conteúdo novo guardado; mensagens que
  chegam nesse período são descartadas (os avisos continuam contados, como na 004). Reativar retoma a
  coleta só do que chegar depois. O conteúdo já guardado não é lido por ninguém enquanto desativada e
  segue a retenção. Motivo: quem não pode entrar não deve acumular dados; as mensagens continuam no
  celular.
- Q: O que acontece com o histórico anterior à conexão? → A: Não é importado. Só entra mensagem
  enviada depois do início do vínculo vigente (para as conexões existentes na atualização, depois do
  início da coleta). Motivo: a integração não grava mensagens; importar o histórico do aparelho é
  mais dado, mais risco e não foi pedido.
- Q: Quem autoriza a coleta? → A: A dona da conexão, por um aceite explícito. Em pareamento novo, o
  aceite é a confirmação da informação de privacidade da 004 (FR-009), ampliada. Em conexão existente
  na atualização, a coleta só começa quando a dona abre a caixa de entrada e aceita. Antes disso as
  mensagens chegam, só os avisos são contados e nada é guardado. Motivo: a pessoa pareou sob a regra
  "só avisos"; guardar conteúdo é uma mudança de promessa.
- Q: Mídias? → A: Escopo enxuto. Guarda-se o arquivo somente de imagens, até 2 MB cada e 200 MB por
  conexão; todo o resto (áudio, vídeo, documento, figurinha, localização, contato) guarda só tipo,
  tamanho e legenda, sem o arquivo. Nada de enviar mídia. Motivo: cobre "mídias" do produto sem
  transformar a plataforma em armazém de arquivos nem crescer sem controle.
- Q: Quem configura a retenção e como? → A: A dona da conexão, em dias inteiros de 1 a 180, padrão 30.
  Reduzir exige confirmação e apaga o que passou do novo prazo; aumentar não recupera o que já saiu.
- Q: Atualização em tempo real? → A: Não. A tela se atualiza por consulta periódica; mensagem nova
  aparece em até 10 s com a tela aberta. Motivo: mais simples; tempo real pode vir depois.
- Q: Edição e apagamento de mensagens no WhatsApp são refletidos? → A: Não. É limite declarado: a cópia
  guardada não acompanha edição nem "apagar para todos", mas sai pela retenção. Motivo: escopo; a
  limitação é informada à pessoa.
- Q: Procurar e filtrar? → A: Fora de escopo, salvo listar por mais recente e filtrar mídias por tipo.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Ler as próprias conversas (Priority: P1)

Uma dona de conta com WhatsApp pareado e coleta aceita vê as conversas individuais e de grupo, os
contatos e as mensagens, em ordem, e acompanha as novas.

**Why this priority**: é o valor central; sem isso nada mais existe.

**Independent Test**: com a integração simulada, entregar avisos de mensagens sintéticas e conferir
telas e respostas da API.

**Acceptance Scenarios**:

1. **Dado** uma conta com coleta aceita, **Quando** chega o aviso de uma mensagem recebida de uma
   pessoa, **Então** surge uma conversa individual (se não existia), com a mensagem, o contato e o
   horário da mensagem, e ela aparece na lista em até 10 s com a tela aberta.
2. **Dado** uma mensagem enviada pelo celular da dona, **Quando** o aviso chega, **Então** ela entra na
   mesma conversa, marcada como enviada pelo celular.
3. **Dado** uma mensagem de grupo, **Quando** chega, **Então** a conversa de grupo mostra o nome do
   grupo e, em cada mensagem, o nome de quem escreveu; a tela não oferece campo de resposta.
4. **Dado** conversas com mensagens, **Quando** a dona abre a lista, **Então** vê as conversas da mais
   recente para a mais antiga, com a última mensagem; ao abrir uma, vê as mensagens em ordem de
   horário, carregadas por partes (as mais antigas sob pedido).
5. **Dado** a lista de contatos, **Quando** a dona a abre, **Então** vê as pessoas com conversa
   individual (nome informado pelo WhatsApp e número) e chega à conversa de cada uma; quem só escreveu
   em grupo não é contato.
6. **Dado** uma mensagem de tipo que a plataforma não trata (reação, enquete, edição), **Quando**
   chega, **Então** a conversa mostra um marcador "tipo não suportado", sem conteúdo.
7. **Dado** o mesmo aviso entregue duas ou mais vezes (nova tentativa da integração), **Quando**
   chega de novo, **Então** a mensagem não duplica e a contagem de avisos não aumenta pela repetição.
8. **Dado** mensagens que chegam fora de ordem, **Quando** exibidas, **Então** seguem o horário da
   mensagem, não o da chegada.
9. **Dado** uma mensagem de horário anterior ao início do vínculo vigente (histórico entregue ao
   parear), **Quando** chega, **Então** não é guardada; o aviso é contado.
10. **Dado** uma conexão existente na atualização sem aceite, **Quando** chegam mensagens, **Então**
    nada é guardado e os avisos são contados; a caixa de entrada mostra a informação e o botão de
    aceite, e só o que chegar depois do aceite passa a ser guardado.

### User Story 2 - Ninguém lê a caixa de entrada alheia nem herda o histórico (Priority: P1)

**Why this priority**: conteúdo de terceiros; é a obrigação herdada da 004 e a constitution II.

**Independent Test**: duas contas com conteúdo sintético, redefinição de senha, desativação e
intercalação forçada com a chegada de mensagens.

**Acceptance Scenarios**:

1. **Dado** duas contas com conteúdo, **Quando** uma lista, abre ou pede mídia/conversa pelo
   identificador da outra, **Então** a resposta é a mesma de um item inexistente (404), nada da outra
   aparece em listas, contagens ou erros, e o administrador não lê conteúdo de nenhuma conta comum.
2. **Dado** qualquer rota da caixa de entrada sem acesso válido, ou com senha provisória, **Quando**
   chamada, **Então** é recusada sem ler nada; `x-account-name` divergente responde `409
   ACCOUNT_CHANGED` (004).
3. **Dado** uma conta com conteúdo, **Quando** o administrador define nova senha provisória e a conta
   a troca, **Então** a caixa de entrada começa vazia e nenhuma rota devolve o conteúdo anterior à
   redefinição (conversas, contatos, mensagens, imagens), inclusive por identificador conhecido; a
   tela mostra, com a data, que houve redefinição de senha e que o histórico anterior não está
   disponível.
4. **Dado** uma conta sem conteúdo ou sem vínculo, **Quando** a senha é redefinida, **Então** a resposta
   ao administrador é a mesma (não revela se havia conteúdo); a confirmação prévia avisa que
   "histórico de conversas existente, se houver, deixará de ser exibido".
5. **Dado** uma mensagem chegando enquanto a redefinição ocorre (intercalação forçada), **Quando** as
   duas terminam, **Então** a mensagem foi guardada e selada com o restante, ou foi recusada; nunca
   fica legível com a nova senha.
6. **Dado** os avisos de uma conta, **Quando** a nova senha entra, **Então** o registro de avisos
   (tipo, horário, quantidade) continua visível (decisão registrada).
7. **Dado** uma conta desativada, **Quando** chegam mensagens do vínculo, **Então** nada é guardado e
   os avisos continuam contados; **Quando** a conta é reativada, **Então** só passam a ser guardadas as
   mensagens posteriores à reativação.
8. **Dado** uma mensagem chegando enquanto a conta é desativada (intercalação forçada), **Quando**
   terminam, **Então** ou foi guardada antes da desativação ou foi descartada; nunca guardada depois
   dela.
9. **Dado** uma redefinição cuja gravação da senha falha (acesso do administrador vencido ou
   armazenamento fora, forçado entre os passos), **Quando** termina, **Então** o estado final é: sem
   vínculo (encerrado pela 004), conteúdo legível pela dona com a senha antiga, coleta parada
   até novo pareamento e novo aceite, e nada selado pela metade.
10. **Dado** a troca da própria senha pela dona, **Quando** concluída, **Então** o conteúdo permanece
   legível (quem troca conhece a senha antiga). A recuperação do administrador pelo terminal
   (`admin:recover`) também não sela: quem a executa já controla os dados (003).

### User Story 3 - Controlar a retenção e apagar de verdade (Priority: P1)

**Why this priority**: o produto promete 30 dias por padrão e até 180; apagar é verificável.

**Independent Test**: relógio simulado e conferência do armazenamento (`pnpm check:retention`).

**Acceptance Scenarios**:

1. **Dado** uma conexão nova, **Quando** a dona abre a configuração, **Então** o prazo é 30 dias e
   aceita inteiros de 1 a 180; outros valores são recusados sem alterar nada.
2. **Dado** conteúdo com horário mais antigo que o prazo, **Quando** a dona consulta, **Então** ele não
   aparece em nenhuma rota, mesmo antes do apagamento físico; **Quando** passa até 1 hora do
   vencimento, **Então** já foi apagado (FR-022: mensagens, imagens, e conversas e contatos que ficaram
   sem mensagem, removidos das tabelas, sem arquivo à parte), o que `pnpm check:retention` confirma
   nesse sentido e somente nele.
3. **Dado** conteúdo selado, **Quando** vence, **Então** é apagado do mesmo modo.
4. **Dado** a redução do prazo, **Quando** a dona confirma (a tela diz o que será apagado), **Então**
   o que passou do novo prazo é apagado e sai de todas as rotas; aumentar o prazo não traz de volta o
   que já saiu.
5. **Dado** a ação "apagar todo o histórico", **Quando** a dona confirma, **Então** todo o conteúdo da
   conexão, selado ou não, é apagado e some das rotas; a conexão, a retenção e os avisos permanecem.
6. **Dado** desconectar o número, **Quando** concluído, **Então** o conteúdo guardado permanece pelo
   prazo e a dona continua lendo; um novo pareamento não apaga nem mistura além disso (as conversas
   continuam da conexão).
7. **Dado** o armazenamento fora do ar, **Quando** o apagamento por prazo não roda, **Então** o
   conteúdo vencido continua sem aparecer (a consulta também falha com 503) e é apagado ao voltar,
   em até 5 minutos.

### User Story 4 - Responder à mão em conversas individuais (Priority: P2)

**Why this priority**: já é pedido pelo produto, mas depende da leitura.

**Independent Test**: integração simulada que confirma, recusa ou não responde.

**Acceptance Scenarios**:

1. **Dado** uma conversa individual com vínculo conectado, **Quando** a dona envia um texto, **Então**
   a mensagem aparece como enviada pela plataforma só depois que a integração confirma; até lá
   aparece como "enviando".
2. **Dado** uma conversa de grupo, **Quando** se tenta responder (tela ou API), **Então** a tela não
   oferece o campo e a API recusa sem acionar a integração.
3. **Dado** a integração recusando ou indisponível, **Quando** se envia, **Então** a mensagem aparece
   como "não enviada", com a causa em código estável, sem ser guardada como enviada; a dona pode
   tentar de novo.
4. **Dado** um envio sem resposta no prazo, **Quando** esgota, **Então** a mensagem fica "sem
   confirmação"; a plataforma não reenvia sozinha; se a integração depois avisar da mesma mensagem,
   ela passa a enviada sem duplicar.
5. **Dado** o mesmo envio disparado duas vezes (clique duplo, nova tentativa de rede), **Quando**
   chegam ao backend, **Então** a plataforma aciona a integração uma só vez e guarda uma só mensagem.
6. **Dado** vínculo não conectado, senha provisória, conta desativada, texto vazio, texto de mais de
   4.096 caracteres, ou mais de 20 envios em 1 minuto na conexão, **Quando** se envia, **Então** é
   recusado com código estável, sem acionar a integração.
7. **Dado** envio em andamento quando o acesso é encerrado, o vínculo é substituído ou a senha é
   redefinida, **Quando** conclui, **Então** não é guardado em caixa selada nem em vínculo posterior
   (regras de efeito atrasado da 004, FR-019).

### User Story 5 - Ver mídias (Priority: P2)

**Why this priority**: pedido no produto, com escopo mínimo.

**Independent Test**: imagens e outros tipos sintéticos, com a integração simulada.

**Acceptance Scenarios**:

1. **Dado** uma imagem de até 2 MB, **Quando** a mensagem chega e o arquivo é obtido, **Então** aparece
   na conversa e na tela de mídias, com legenda se houver, servida só à dona e nunca por endereço sem
   acesso válido.
2. **Dado** imagem acima de 2 MB, quota de 200 MB da conexão esgotada, ou arquivo não obtido da
   integração, **Quando** a mensagem chega, **Então** a mensagem é guardada com marcador "imagem não
   guardada" e o motivo (código), sem perder texto ou legenda.
3. **Dado** áudio, vídeo, documento, figurinha, localização ou contato, **Quando** chega, **Então** a
   conversa mostra o tipo, tamanho (se informado) e legenda, sem arquivo.
4. **Dado** a tela de mídias, **Quando** aberta, **Então** lista imagens e itens de outros tipos do mais
   recente ao mais antigo, filtráveis por tipo, com atalho para a conversa.
5. **Dado** um arquivo que não é imagem de verdade (tipo declarado diferente do conteúdo), **Quando**
   chega, **Então** é tratado como não guardado; a plataforma nunca devolve conteúdo recebido como
   algo executável pelo navegador.

### User Story 6 - Atualizar o ambiente da 004 (Priority: P1)

**Independent Test**: criar o ambiente na versão da 004, parear de forma simulada, atualizar.

**Acceptance Scenarios**:

1. **Dado** um ambiente da 004 com conexões e avisos, **Quando** atualiza, **Então** as conexões e os
   avisos permanecem, as contas seguem logadas (se o acesso não venceu) e nenhuma conexão tem coleta
   ativa até o aceite de cada dona.
2. **Dado** a atualização com a integração fora, **Quando** conclui, **Então** não depende dela e não
   altera dados anteriores em caso de falha.
3. **Dado** o ambiente atualizado, **Quando** `pnpm check:retention` roda, **Então** aprova só o
   conteúdo declarado (mensagens, contatos, conversas, imagens, configuração e aceite) e reprova
   qualquer outro.

### Edge Cases

- Aviso malformado, sem origem autenticada, de instância sem vínculo vigente ou com tipo de mensagem
  fora do conjunto aceito: recusado como na 004; nada é guardado.
- Texto acima de 65.536 caracteres: guardado truncado, com marcação. Corpo de aviso acima do limite
  validado: recusado.
- Armazenamento indisponível ao receber: resposta `503`; nada é guardado nem contado, para a
  integração tentar de novo (a repetição não duplica).
- Duas mensagens simultâneas do mesmo contato novo: uma só conversa e um só contato.
- Dois números em uma conta ao longo do tempo (desconectar e parear outro): as conversas continuam
  da conexão; a plataforma não separa por número.
- Integração fora: leitura da caixa de entrada continua funcionando; envio responde indisponível;
  mídias a obter ficam "não guardadas".
- Contato sem nome informado: mostra-se o número; nome e número nunca vão a logs, erros, URLs de
  tela ou títulos de página.
- Grupo cujo nome muda: vale o último nome recebido.
- Mensagem enviada pelo celular para quem nunca escreveu: cria a conversa.
- Conta com milhares de mensagens: listas paginadas, resposta da primeira página em até 2 s com 50.000
  mensagens guardadas.
- Redefinição que a 004 recusa (integração sem confirmar): nada é selado.
- Dois acessos da dona em abas: cada pedido segue as regras de isolamento da 004.
- Conversa excluída pela retenção durante a leitura: a tela mostra a conversa como indisponível, sem erro.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: O backend MUST guardar, por conexão, as mensagens que chegam por avisos válidos da
  integração (recebidas e enviadas pelo celular), com: conversa, contato (ou grupo e autor), horário,
  origem, tipo e texto. A coleta MUST ocorrer somente com aceite da dona (FR-004) e vínculo vigente
  na conexão, no mesmo ato que confere o vínculo (sem intervalo observável).
- **FR-002**: Cada mensagem MUST ser única por conexão e identificador de mensagem; repetição MUST
  NOT duplicar nem recontar avisos. Contato e conversa MUST ser únicos por conexão sob chegadas
  simultâneas. A ordem exibida e a retenção MUST usar o horário da mensagem limitado ao instante da chegada
  (horário bruto futuro vale como o da chegada); o descarte de FR-003 usa o horário bruto.
- **FR-003**: Mensagem com horário bruto (o informado pelo WhatsApp) anterior ao início do vínculo vigente MUST NOT ser guardada.
  O histórico anterior à conexão MUST NOT ser importado em nenhum caso. Mensagem com a coleta
  inativa (sem aceite, conta desativada) MUST NOT ser guardada nem retida para depois.
- **FR-004**: A coleta MUST ser ativada por aceite explícito da dona da conexão, depois de ver uma
  informação clara de que: a plataforma guarda cópia das mensagens (texto e imagens) de conversas
  individuais e de grupos por N dias; quem administra a máquina alcança tecnicamente os dados; a
  redefinição da senha por outra pessoa sela o histórico; edição e "apagar para todos" não são
  refletidos. Em pareamento novo, a confirmação de 004 FR-009 MUST incluir isso e valer como aceite.
  O aceite é por conexão, registrado com a data e a versão do texto; mudança da versão do texto, constante no código, MUST
  exigir novo aceite, e até lá a coleta pausa (como sem aceite). Conexão `operator` sem dono (sem
  administrador) MUST NOT coletar. Desconectar e parear de novo mantém retenção e aceite, e o pareamento
  novo repete a confirmação ampliada.
- **FR-005**: Toda rota da caixa de entrada MUST derivar a conexão do acesso autenticado (nenhuma recebe
  conta ou conexão), exigir conta ativa com senha definitiva e `x-account-name` (004), e MUST
  responder igual (404) a item inexistente e a item de outra conta. Nada de uma conta MUST aparecer
  para outra, inclusive o administrador, em lista, contagem, ordenação, erro ou mídia.
- **FR-006**: A plataforma MUST oferecer: lista de conversas (individuais e de grupo) com última
  mensagem, mensagens de uma conversa em ordem e paginadas, lista de contatos (pessoas com conversa
  individual), tela de mídias com filtro por tipo e a configuração de retenção. Novas mensagens
  MUST aparecer em até 10 s com a tela aberta.
- **FR-007**: Conversas de grupo MUST ser somente de leitura: sem rota nem controle de envio.
- **FR-008**: A resposta manual MUST: valer só em conversa individual existente e vínculo conectado;
  enviar texto de 1 a 4.096 caracteres; guardar a mensagem como enviada somente depois da confirmação
  da integração; tratar prazo vencido como "sem confirmação" sem reenviar; ser idempotente por
  chave de envio criada pela tela; aceitar no máximo 20 envios por minuto por conexão; não acionar a
  integração quando recusada; reconciliar o aviso da própria mensagem sem duplicar, casando pelo identificador de mensagem que a
  integração devolve ao confirmar; o aviso que chegar antes da confirmação MUST ser guardado sem
  duplicar e a confirmação o reconhece (resulta uma só mensagem). A chave de envio vale 24 horas;
  a mesma chave com texto diferente MUST ser recusada; envio recusado pelo limite de 20 por minuto
  conta no limite, e o recusado por validação não conta.
- **FR-009**: Redefinir a senha de uma conta (por outra pessoa, 004 FR-010) MUST selar todo o conteúdo
  já guardado da conta. A selagem e a gravação da senha provisória MUST valer como um efeito único,
  tudo ou nada: se a gravação falhar (acesso do administrador vencido, armazenamento fora), só a
  selagem é desfeita e o conteúdo continua legível pela dona. O encerramento do vínculo é regido pela
  004 (FR-010, FR-019): é feito antes, na integração, e nunca é desfeito; o vínculo já encerrado
  permanece encerrado e a dona pode parear de novo (com novo aceite), mantendo o conteúdo. Esta
  feature não promete desfazer nada na integração. Conteúdo selado MUST NOT ser legível por rota alguma nem pela nova senha, e MUST ser apagado
  no prazo normal. Mensagem concorrente MUST ficar selada ou ser recusada. A redefinição que a 004
  recusa MUST NOT selar. A resposta MUST NOT revelar se havia conteúdo. Troca da própria senha e
  `admin:recover` MUST NOT selar. A caixa de entrada MUST mostrar a data da última redefinição.
- **FR-010**: Registro de avisos (tipo, horário, quantidade) MUST continuar não selado e visível à
  conta depois de qualquer redefinição (decisão herdada).
- **FR-011**: Conta desativada MUST NOT acumular conteúdo novo (avisos continuam contados) e MUST NOT
  ter conteúdo legível; reativar MUST retomar a coleta apenas para mensagens posteriores, sem novo
  aceite se este foi dado e a conexão não mudou.
- **FR-012**: Retenção: por conexão, inteiros de 1 a 180 dias, padrão 30, medidos pelo horário da
  mensagem. Conteúdo vencido MUST deixar de ser legível imediatamente e MUST ser apagado em até 1
  hora, e em até 5 minutos depois de o armazenamento voltar. Conversas e contatos sem mensagem MUST
  ser removidos. Redução MUST exigir confirmação. Só a dona altera.
- **FR-013**: A dona MUST poder apagar todo o histórico da conexão, com confirmação; isso apaga também o
  conteúdo selado e preserva conexão, retenção, aceite e avisos.
- **FR-023**: Retenção alterada ou "apagar todo o histórico" durante uma varredura vale a partir da
  confirmação; mensagens que chegam depois seguem o novo prazo.
- **FR-014**: Mídia: guarda-se o arquivo, dentro do armazenamento da aplicação (sem volume, pasta ou
  serviço novo; o arquivo sai junto com a mensagem, como parte do prazo de FR-012), somente de imagens (JPEG, PNG, WebP verificadas pelo
  conteúdo; WebP animado ou enviado como figurinha é figurinha, sem arquivo) de até 2 MB
  medidos sobre o arquivo recebido, antes de decodificar, e de no máximo 4.096 por 4.096 pixels
  conferidos sem decodificar a imagem inteira, até 200 MB por conexão; demais mídias guardam só tipo, tamanho e legenda.
  Imagem não guardada MUST manter a mensagem e indicar o motivo por código. A entrega da imagem MUST
  exigir acesso válido da dona, nunca ser executável pelo navegador e nunca ser servida de um
  endereço público. Nenhuma mídia é enviada pela plataforma.
- **FR-015**: Mensagem de tipo não tratado MUST ser guardada apenas como marcador de tipo, sem
  conteúdo. Texto acima de 65.536 caracteres MUST ser truncado com marcação.
- **FR-016**: O modelo MUST estar preparado para a 006 sem implementá-la: cada mensagem com origem
  que admita novos valores (hoje recebida, celular, plataforma) e cada contato apto a ganhar
  atributos próprios depois (como "resposta manual"). Nenhuma tela, rota ou configuração do agente
  existe nesta feature.
- **FR-017**: Conteúdo, nomes e números MUST NOT aparecer em logs, mensagens de erro, URLs, títulos de
  página ou respostas de erro. A proteção do log do `postgres` e do `appdb` (001 T059) MUST continuar valendo com mensagens
  sintéticas passando pela Evolution real, inclusive em instruções que falham. Testes, fixtures e documentação MUST usar dados sintéticos. Dados de
  mensagens MUST NOT sair para serviço externo; a única comunicação externa com mensagens continua a
  da Evolution com o WhatsApp. O que o aviso traz além do necessário MUST ser descartado.
- **FR-018**: Armazenamento fora MUST responder 503 em até 4 s, sem guardar nem contar nada e sem
  gravar para depois (como na 004). A recuperação MUST ser automática.
- **FR-019**: A atualização do ambiente da 004 MUST preservar contas, conexões e avisos, sem coleta
  ativa até o aceite, sem depender da integração e sem alterar dados anteriores em caso de falha.
- **FR-020**: Telas e mensagens novas MUST cumprir as regras da 002 (en, es, tokens de cor,
  responsividade). Mensagens de erro MUST ser códigos estáveis traduzidos na interface.
- **FR-021**: MUST atualizar: `README.md`; `docs/architecture.md` (retenção, "mensagens não são
  gravadas", quem chama o quê, comunicações com conteúdo, selagem, apagamento); `docs/glossary.md`
  (termos e textos novos); `docs/validacao-final.md` (pendências humanas); `docs/decisoes.md`;
  `docs/roadmap.md`; `docs/organization.md` se a área nova exigir; e `pnpm check:retention` (declarar
  o conteúdo permitido, reprovar o resto, e verificar o apagamento por prazo). Em
  `docs/validacao-final.md` e `docs/architecture.md` MUST constar o que `check:retention` NÃO prova:
  resíduo físico no armazenamento (FR-022), cópias fora do prazo da 005 (identificadores de contatos
  em `evolution_instances`, que seguem a vida da conexão e só saem com `pnpm env:clean` ou ao
  remover a instância) e conteúdo no celular ou no WhatsApp. A promessa de retenção mostrada na tela
  MUST declarar esse limite dos identificadores.
- **FR-022**: **Apagado** significa removido das tabelas do armazenamento da aplicação (mensagens,
  imagens, conversas, contatos) e ausente de toda rota. A plataforma não compacta nem reescreve o
  armazenamento: o espaço é reaproveitado e a limpeza automática rotineira do banco o recupera; restos
  físicos (páginas ainda não reaproveitadas, registro de transações) podem existir até lá e somem com
  `pnpm env:clean`, risco declarado. Não há backup nem exportação fora dos volumes locais, e
  nenhum volume novo é criado: `check:env` continua reprovando volume fora do desenho.

### Substituições de requisitos anteriores

| Requisito anterior | Passa a valer |
|---|---|
| `docs/architecture.md`, "mensagens, mídias, contatos, conversas... não são gravadas em banco algum" | gravadas no armazenamento da aplicação, nos limites deste spec; a Evolution segue sem gravar |
| 001, "não guarda conteúdo" para avisos; `check:retention` reprova qualquer dado além do declarado | o conteúdo declarado aqui é permitido; o resto continua reprovado |
| 004 FR-009, informação antes de parear | ampliada (FR-004) e vale como aceite da coleta |
| 004 FR-010, redefinir encerra o vínculo | também sela o conteúdo (FR-009) |
| 004, desativar não para a contagem de avisos e "a 005 deve reavaliar" | contagem continua; conteúdo não é guardado (FR-011) |
| 004 Assumptions, risco aceito da senha provisória | resolvido: conteúdo selado; avisos visíveis por decisão (FR-009, FR-010) |
| 003 FR-013, dado com dono | vale para cada item da caixa de entrada (FR-005) |

### Fora de Escopo

Agente de IA, prompts, horários, contatos de resposta manual, aprovação (006); OpenRouter (007);
revisão de segurança e privacidade final (008). Importar histórico do aparelho; envio de mídia; busca;
edição e exclusão refletidas; reações; exportação; apagar uma conversa só; tempo real; arquivos além de
imagens; separar conversas por número; notificações.

### Key Entities

- **Mensagem**: conexão, conversa, identificador externo, horário, origem, tipo, texto, estado de envio.
- **Conversa**: conexão, individual ou grupo, contato ou nome do grupo, última mensagem.
- **Contato**: conexão, nome informado, número.
- **Imagem**: mensagem, tipo, tamanho, arquivo, ou motivo de não guardada.
- **Configuração da caixa de entrada**: conexão, retenção em dias, aceite e data, data da última redefinição.
- **Selo**: marca do conteúdo anterior a uma redefinição, não legível.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Uma mensagem sintética entregue aparece na tela em até 10 s; 100% das repetições do
  mesmo aviso resultam em uma mensagem.
- **SC-002**: Em testes com duas contas, 0 itens de uma conta aparecem para a outra em todas as rotas;
  o administrador lê 0 itens de contas comuns.
- **SC-003**: Depois de qualquer redefinição, 0 itens anteriores legíveis em todas as rotas, inclusive
  com intercalação forçada de chegada de mensagem.
- **SC-004**: Com conta desativada ou sem aceite, 0 mensagens guardadas.
- **SC-005**: Conteúdo vencido ilegível imediatamente e apagado (definição de FR-022) em até 1 hora;
  `pnpm check:retention` comprova a ausência de linhas vencidas, e não o resíduo físico (FR-022);
  prazo de 1 a 180 aceito, fora disso recusado.
- **SC-006**: Resposta manual: 0 envios em grupo, 1 mensagem por chave de envio, 0 mensagens "enviadas"
  sem confirmação.
- **SC-007**: Durante o `verify:real` e em erros forçados (violação de unicidade, 503, aviso
  malformado), a varredura dos logs de todos os serviços (appdb, backend, nginx, Evolution, postgres)
  encontra 0 ocorrências de conteúdo, nome ou número sintético, com mensagens sintéticas passando pela
  Evolution real.
- **SC-008**: Textos novos em inglês e espanhol, revisão humana registrada como pendência.
- **SC-009**: `pnpm verify` e `pnpm verify:real` (que inclui `test:storage`, o SC-010 e o cenário de caixa de entrada com a Evolution real e
  dados sintéticos) passam.
- **SC-010**: Verificação do `test:storage`, parte do `pnpm verify:real` (não do `pnpm verify`, pois
  um dublê não mede o tempo do banco), com 50.000 mensagens sintéticas em uma conexão no
  armazenamento real (ambiente descartável, máquina de desenvolvimento), mede a
  primeira página de conversas e de mensagens em até 2 s.

## Assumptions

- Ambiente local; quem controla a máquina alcança tecnicamente os dados (como na 003); o isolamento
  vale entre contas, pela plataforma.
- A cópia guardada pode ficar defasada do WhatsApp (edições, exclusões, mensagens anteriores ao
  vínculo ou perdidas com a plataforma fora); a plataforma não promete espelho completo.
- Mensagem chega pela Evolution por aviso autenticado (001/004) e a integração tenta de novo até 3
  vezes em falha; o que a integração entrega de histórico ao parear é descartado por FR-003.
- Conta nova não tem conteúdo; a selagem a atinge só se houver.
- A dona que esquece a senha perde o acesso ao histórico (selado) mas mantém as mensagens no celular;
  é custo aceito pelo ganho em privacidade.
- Fica como pendência humana, para a 008, a revisão jurídica e da base legal (por exemplo LGPD) de
  guardar conteúdo de terceiros; consta em `docs/validacao-final.md` e não bloqueia o merge.
- Pendências humanas, que não bloqueiam o merge: receber e responder mensagens com número real em
  uma conta; conferir no uso real a retenção; revisar textos em inglês e espanhol; conferir que o
  histórico selado não aparece depois de redefinir a senha de uma conta real.
