# Pareamento e desconexão de números reais, por conta

Roteiro manual que comprova a ligação com o WhatsApp de ponta a ponta. É o único passo que usa um
número real; todo o restante é testado com dados sintéticos.

## Antes de começar: leia

- **Mensagens reais passam por este ambiente.** Depois do pareamento, as mensagens recebidas no
  número chegam à integração de WhatsApp (Evolution API) nesta máquina. Elas são guardadas somente
  depois do **aceite** da caixa de entrada pela conta, pelo prazo de retenção (30 dias por padrão),
  e nunca são escritas em log. Sem aceite, a plataforma não guarda nenhum conteúdo.
- **Aceite antes de receber.** O pareamento mostra o aviso de privacidade da caixa de entrada: o que
  é guardado, por quanto tempo e o limite dos identificadores de contatos. Sem aceite, a conta vê a
  informação e o botão de aceite, e nada é coletado.
- **Conexões da 004 têm limite.** Um número pareado antes da 005 não recebe imagens nem nomes de
  grupos até ser desconectado e pareado de novo (novo pareamento).
- **Cada conta tem a própria conexão.** Toda conta ativa, com a senha definitiva, pareia o próprio
  número; ninguém vê a conexão, o QR code ou os avisos de outra conta, nem o administrador. A
  interface mostra um **aviso de privacidade** antes do pareamento: o QR code dá a quem o ler acesso
  à sessão daquele número, então leia-o só com o aparelho de quem pareia.
- **Use números de teste.** Cada número deve ser seu ou usado com autorização de quem é dono dele, e
  os dois do roteiro devem ser isolados de pessoas e grupos reais.
- **Redefinir a senha de uma conta encerra a conexão dela.** Quando o administrador define uma nova
  senha provisória para uma conta pareada, a instância dela é removida da integração (a interface
  pede confirmação antes). Sem a integração disponível, a senha não muda.
- **Remover pelo celular continua necessário.** Remover a instância não garante que o aparelho
  desfaça o vínculo na hora: confira em Aparelhos conectados e remova o dispositivo por lá. Uma
  instância que sobrar na integração por falha no meio da operação (resíduo) é removida pelo backend
  em até 90 s, mas até lá o vínculo no celular pode continuar de pé (risco residual).
- **Risco de restrição.** A integração usa um protocolo não oficial: o pareamento pode deixar de
  funcionar a qualquer momento, e o WhatsApp pode restringir ou bloquear o número pareado.
- **Evidência é somente passa ou falha** por passo. Não faça capturas de tela do QR code, não copie
  números, nomes ou conteúdo de mensagens para o PR, para chats ou para arquivos.
- Não compartilhe a saída de `docker compose config` nem de `docker inspect`: elas mostram os
  segredos da sua configuração.

## O que fica retido

| Onde | O quê |
|---|---|
| banco da integração (volume `postgres_data`) | nome da instância (um por conta: `wa-` e 32 hexadecimais; `operator` só na sessão anterior à 004), token da instância, número, identificador, nome de perfil e URL da foto **do próprio número pareado**, estado e motivo de desconexão; credenciais criptográficas da sessão; opções, endereço do backend e o segredo do aviso |
| volume `evolution_instances` | chaves do protocolo (sessões por contato, chaves de grupo, mapeamento de identificadores, lista de dispositivos). **Os nomes e o conteúdo desses arquivos incluem identificadores (números) de contatos**: são indispensáveis para manter a sessão, **não são cifrados** e ficam somente nesta máquina |
| armazenamento da aplicação (volume `appdb_data`) | tipo, horário e quantidade de avisos por conexão, sem conteúdo nem contato; por conexão, só o identificador, a conta, o nome da instância e a situação do vínculo |
| volume `backend_data` | o `notices.json` anterior à atualização, preservado e somente para leitura (vazio em ambiente novo) |
| armazenamento da aplicação (volume `appdb_data`) | caixa de entrada de contas com aceite: mensagens (texto, nome e número), contatos, conversas, imagens e o prazo de retenção, até o prazo e o selo da redefinição de senha |
| armazenamento da aplicação (volume `appdb_data`) | contas (nome de acesso, senha somente como `scrypt` com sal), acessos em vigor (somente o hash do token, por no máximo 8 horas) e controle de tentativas (sem o nome legível) |

O conteúdo da caixa de entrada (mensagens, contatos, conversas e imagens) fica somente no armazenamento
da aplicação, de contas com aceite, e some pelo prazo de retenção. `pnpm check:retention` confere que
não há linha vencida. Ele **não** prova o resíduo físico no banco, os identificadores de contatos em
`evolution_instances` (que só saem com `pnpm env:clean` ou ao remover a instância) nem o que está no
celular ou no WhatsApp. Os logs da integração passam por um filtro que descarta todo o texto original.

## Comunicação externa

- **A única comunicação externa que envolve mensagens é a ligação entre a integração de WhatsApp e o
  próprio WhatsApp**, para manter a sessão pareada e receber avisos.
- A integração também consulta a versão do protocolo em `web.whatsapp.com` (com alternativa no
  GitHub), sem dados de mensagem.
- Nada é enviado a serviços de telemetria, relatório de erros ou IA.

## Preparação

1. Siga o [README](../README.md) até o ambiente saudável: `pnpm env:up` e `pnpm env:ps` com as cinco
   partes `healthy`. Crie o administrador com `pnpm admin:create`, se ainda não existir, e uma
   segunda conta pelo administrador, com a senha provisória trocada no primeiro acesso: cada uma vê
   somente a própria sessão, o QR code e os avisos.
2. Abra `http://localhost:8080` (ou a porta definida em `WEB_PORT`). Este roteiro cita os textos da
   interface em inglês: se ela abrir em espanhol, escolha "English" no seletor do topo da página.
   A seção de estado mostra o backend, a integração de WhatsApp e o armazenamento.
3. Tenha à mão os celulares dos dois números de teste e um aparelho que possa enviar mensagens a ambos. Use duas abas ou dois navegadores, uma por conta.

## Roteiro

Marque passa ou falha em cada passo.

| # | Passo | Resultado esperado |
|---|---|---|
| 1 | Sem entrar, abrir `http://localhost:8080/api/whatsapp/session` | resposta `401`, sem informação sobre a sessão |
| 2 | Na página, informar o nome do administrador em "Access name" e uma senha errada em "Password" e clicar em "Sign in" | "Access denied.", sem detalhes |
| 3 | Informar a senha certa e clicar em "Sign in" | área da conta, com "Session: not connected" |
| 4 | Clicar em "Pair" e ler o QR code com o celular (WhatsApp, em Aparelhos conectados) | "Session: connected" em até 3 minutos contados do passo 3 |
| 5 | Do outro aparelho, enviar ao número o texto sintético `TESTE-SINTETICO-001` | a linha "New messages" dos avisos sobe em até 30 segundos; o texto só aparece na caixa de entrada depois do aceite, e a tela de avisos não mostra conteúdo, nome nem número |
| 6 | Tentar parear de novo | o botão "Pair" fica desabilitado; a sessão não é substituída |
| 7 | `pnpm env:down` e `pnpm env:up` | na página (entrando de novo, se o acesso tiver vencido), a sessão volta a "Session: connected" sem QR code, e os avisos continuam contados |
| 8 | `pnpm check:retention` | as tabelas da integração com 0; o armazenamento da aplicação com avisos, contas, acessos, tentativas, versões da estrutura e, para contas aceitas, a caixa de entrada dentro do prazo; resultado `ok` |
| 9 | `pnpm env:logs` filtrado por `TESTE-SINTETICO-001`: `pnpm env:logs \| grep -c TESTE-SINTETICO-001` | `0` |
| 10 | `pnpm check:secrets` | zero ocorrências |
| 11 | Ler os logs de todas as partes (`pnpm env:logs`) | sem conteúdo de mensagem, nomes, números, QR code ou segredos; os da `evolution` só têm linhas `evolution-guard:` |
| 12 | Clicar em "Disconnect" e enviar outra mensagem do outro aparelho | "Session: not connected"; a contagem de "New messages" não muda |
| 13 | Parear de novo e remover o dispositivo pelo celular (Aparelhos conectados) | "Session: not connected"; é possível parear novamente |
| 14 | Clicar em "Pair" e deixar o QR code expirar sem ler | um novo QR code aparece (ou volta a ficar disponível em "Pair"), sem reiniciar o ambiente |
| 15 | Com a conta A pareada com o número 1, entrar na conta B (outro navegador) e parear com o número 2 | cada conta mostra "Session: connected" só para si; o botão "Pair" da B não afeta a A |
| 16 | Enviar uma mensagem sintética a cada número | os avisos de cada conta sobem só na conta dona do número; a outra não muda |
| 17 | Na aba da conta A, entrar com outra conta no outro navegador e, voltando à aba da A, agir | a interface descarta a tela e confere o acesso (`ACCOUNT_CHANGED`), sem agir em nome da conta errada |
| 18 | Como administrador, definir nova senha provisória para a conta B, confirmando a redefinição, e conferir o celular 2 | B passa a "Session: not connected" com a senha nova provisória; o aparelho 2 deixa de aparecer em Aparelhos conectados (se ainda aparecer, remova pelo celular); a conta A segue conectada |
| 19 | Remover o dispositivo da conta A pelo celular 1 | A mostra "Session: not connected" e pode parear de novo; B não é afetada |

## Caixa de entrada com mensagens reais

Use os dois números de teste, com mensagens sintéticas (nada de dados de pessoas). Marque passa ou falha
em cada passo; não copie o conteúdo nem os números para o PR.

1. Com a conta A pareada e sem aceite, abrir a caixa de entrada: vê a informação e o botão de aceite,
   e nenhuma conversa. Aceitar com `Accept and continue`.
2. Do outro aparelho, enviar `TESTE-SINTETICO-002` ao número 1: a conversa aparece na caixa de entrada
   em até 30 segundos, com o texto, o nome e o número de teste.
3. Enviar uma imagem sintética ao número 1: a mídia aparece em Mídias e abre pelo navegador. Em
   instância da 004 (sem novo pareamento) ela não é guardada.
4. Num grupo de teste de que o número 1 participa, enviar uma mensagem: o nome do grupo aparece na lista.
   Em instância da 004, o nome não aparece até novo pareamento.
5. Na conversa individual, enviar uma resposta manual a um número de teste e conferir o aparelho do
   destinatário. Se a integração não confirmar o envio, a mensagem fica como não confirmada.
6. Em Ajustes, mudar a retenção para 1 dia e confirmar. As mensagens mais antigas somem da tela na hora.
7. Como administrador, redefinir a senha da conta A: o histórico anterior fica selado (não aparece mais)
   e a data da redefinição aparece nos ajustes.
8. Apagar tudo em Ajustes, com confirmação, e conferir que a caixa de entrada fica vazia.

## Se algo não funcionar

- **QR code não aparece**: aguarde alguns segundos. Se persistir, clique em "Disconnect" e depois em
  "Pair". O backend nunca apaga a sessão por conta própria.
- **"WhatsApp integration unavailable"**: confira `pnpm env:ps` e `pnpm env:logs evolution`.
- **Não consigo entrar**: após 5 senhas erradas o nome fica bloqueado por 15 minutos;
  `pnpm admin:recover` redefine a senha do administrador e remove o bloqueio.
- **"Storage unavailable"**: confira `pnpm env:ps` e `pnpm env:logs appdb`; o backend se recupera
  sozinho quando o armazenamento volta.
- **Avisos não chegam depois de trocar `WEBHOOK_SECRET`**: o segredo é entregue à integração na
  criação da sessão; desconecte e pareie novamente.
- Avisos que chegarem com o backend fora do ar não são recuperados.

## Ao terminar

1. **Desconecte** cada conta pelo botão "Disconnect" e confira o celular de cada número.
2. Para apagar todos os dados locais, inclusive os da sessão: `pnpm env:clean`. A limpeza **não**
   desvincula o dispositivo no celular: se não desconectou antes, remova-o no aparelho, em Aparelhos
   conectados.
