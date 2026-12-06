# Pareamento e desconexão de um número real

Roteiro manual que comprova a ligação com o WhatsApp de ponta a ponta. É o único passo que usa um
número real; todo o restante é testado com dados sintéticos.

## Antes de começar: leia

- **Mensagens reais passam por este ambiente.** Depois do pareamento, as mensagens recebidas no
  número chegam à integração de WhatsApp (Evolution API) nesta máquina. A plataforma não as mostra,
  não as guarda e não as escreve em log, mas elas são processadas aqui.
- **Use um número de teste.** O número deve ser seu ou usado com autorização de quem é dono dele.
- **Risco de restrição.** A integração usa um protocolo não oficial: o pareamento pode deixar de
  funcionar a qualquer momento, e o WhatsApp pode restringir ou bloquear o número pareado.
- **Evidência é somente passa ou falha** por passo. Não faça capturas de tela do QR code, não copie
  números, nomes ou conteúdo de mensagens para o PR, para chats ou para arquivos.
- Não compartilhe a saída de `docker compose config` nem de `docker inspect`: elas mostram os
  segredos da sua configuração.

## O que fica retido

| Onde | O quê |
|---|---|
| banco da integração (volume `postgres_data`) | nome da instância, token da instância, número, identificador, nome de perfil e URL da foto **do próprio número pareado**, estado e motivo de desconexão; credenciais criptográficas da sessão; opções, endereço do backend e o segredo do aviso |
| volume `evolution_instances` | chaves do protocolo (sessões por contato, chaves de grupo, mapeamento de identificadores, lista de dispositivos). **Os nomes e o conteúdo desses arquivos incluem identificadores (números) de contatos**: são indispensáveis para manter a sessão, **não são cifrados** e ficam somente nesta máquina |
| armazenamento da aplicação (volume `appdb_data`) | tipo, horário e quantidade de avisos, sem conteúdo nem contato |
| volume `backend_data` | o `notices.json` anterior à atualização, preservado e somente para leitura (vazio em ambiente novo) |
| armazenamento da aplicação (volume `appdb_data`) | contas (nome de acesso, senha somente como `scrypt` com sal), acessos em vigor (somente o hash do token, por no máximo 8 horas) e controle de tentativas (sem o nome legível) |

Mensagens, mídias, contatos, conversas, etiquetas e histórico **não** são gravados em banco algum
(`pnpm check:retention` confere isso, nos dois bancos). Os logs da integração passam por um filtro que descarta todo o
texto original.

## Comunicação externa

- **A única comunicação externa que envolve mensagens é a ligação entre a integração de WhatsApp e o
  próprio WhatsApp**, para manter a sessão pareada e receber avisos.
- A integração também consulta a versão do protocolo em `web.whatsapp.com` (com alternativa no
  GitHub), sem dados de mensagem.
- Nada é enviado a serviços de telemetria, relatório de erros ou IA.

## Preparação

1. Siga o [README](../README.md) até o ambiente saudável: `pnpm env:up` e `pnpm env:ps` com as cinco
   partes `healthy`. Crie o administrador com `pnpm admin:create`, se ainda não existir: somente ele
   vê a sessão, o QR code e os avisos.
2. Abra `http://localhost:8080` (ou a porta definida em `WEB_PORT`). Este roteiro cita os textos da
   interface em inglês: se ela abrir em espanhol, escolha "English" no seletor do topo da página.
   A seção de estado mostra o backend, a integração de WhatsApp e o armazenamento.
3. Tenha à mão o celular do número de teste e um segundo aparelho que possa enviar uma mensagem a ele.

## Roteiro

Marque passa ou falha em cada passo.

| # | Passo | Resultado esperado |
|---|---|---|
| 1 | Sem entrar, abrir `http://localhost:8080/api/whatsapp/session` | resposta `401`, sem informação sobre a sessão |
| 2 | Na página, informar o nome do administrador em "Access name" e uma senha errada em "Password" e clicar em "Sign in" | "Access denied.", sem detalhes |
| 3 | Informar a senha certa e clicar em "Sign in" | área da conta do administrador, com "Session: not connected" |
| 4 | Clicar em "Pair" e ler o QR code com o celular (WhatsApp, em Aparelhos conectados) | "Session: connected" em até 3 minutos contados do passo 3 |
| 5 | Do outro aparelho, enviar ao número o texto sintético `TESTE-SINTETICO-001` | a linha "New messages" dos avisos sobe em até 30 segundos; a tela não mostra conteúdo, nome nem número |
| 6 | Tentar parear de novo | o botão "Pair" fica desabilitado; a sessão não é substituída |
| 7 | `pnpm env:down` e `pnpm env:up` | na página (entrando de novo, se o acesso tiver vencido), a sessão volta a "Session: connected" sem QR code, e os avisos continuam contados |
| 8 | `pnpm check:retention` | as tabelas da integração com 0; o armazenamento da aplicação somente com avisos, contas, acessos, tentativas e versões da estrutura; resultado `ok` |
| 9 | `pnpm env:logs` filtrado por `TESTE-SINTETICO-001`: `pnpm env:logs \| grep -c TESTE-SINTETICO-001` | `0` |
| 10 | `pnpm check:secrets` | zero ocorrências |
| 11 | Ler os logs de todas as partes (`pnpm env:logs`) | sem conteúdo de mensagem, nomes, números, QR code ou segredos; os da `evolution` só têm linhas `evolution-guard:` |
| 12 | Clicar em "Disconnect" e enviar outra mensagem do outro aparelho | "Session: not connected"; a contagem de "New messages" não muda |
| 13 | Parear de novo e remover o dispositivo pelo celular (Aparelhos conectados) | "Session: not connected"; é possível parear novamente |
| 14 | Clicar em "Pair" e deixar o QR code expirar sem ler | um novo QR code aparece (ou volta a ficar disponível em "Pair"), sem reiniciar o ambiente |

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

1. **Desconecte** pelo botão "Disconnect".
2. Para apagar todos os dados locais, inclusive os da sessão: `pnpm env:clean`. A limpeza **não**
   desvincula o dispositivo no celular: se não desconectou antes, remova-o no aparelho, em Aparelhos
   conectados.
