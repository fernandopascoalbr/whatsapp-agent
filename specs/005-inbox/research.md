# Research: Caixa de entrada

Fonte da Evolution: mapas de código (source maps) da imagem fixada
`evoapicloud/evolution-api:v2.3.8@sha256:b2712c06...`, lidos em 2026-12-06 sem subir ambiente.
`EVO/` é a raiz `src/` desse código.

## R1. Como a Evolution entrega a imagem (pergunta do PO)

- O aviso `MESSAGES_UPSERT` leva `data` = a mensagem (`key {remoteJid, fromMe, id, participant}`,
  `pushName`, `messageType`, `message {...}`, `messageTimestamp` em segundos). **Nunca leva o arquivo**
  por padrão (`EVO/api/integrations/channel/whatsapp/whatsapp.baileys.service.ts`, `messages.upsert`).
- O arquivo só vem se a instância tem `webhook.base64 = true` (`localWebhook.webhookBase64`): então a
  Evolution baixa **toda** mídia (imagem, áudio, vídeo, documento) e a coloca em
  `data.message.base64`. Não há opção por tipo nem por tamanho.
- `POST /chat/getBase64FromMediaMessage/{n}` consulta a tabela `Message` da Evolution quando a mensagem
  não é enviada junto (`getMessage`); com `DATABASE_SAVE_DATA_NEW_MESSAGE=false` a mensagem não existe
  lá. Usá-lo exigiria reenviar a mensagem inteira com `mediaKey`: descartado.

**Decisão**: instâncias novas são criadas com `webhook.base64: true`; o backend lê a imagem de
`data.message.base64`, confere e descarta o resto. **Consequências**: (a) o limite do corpo do aviso
sobe (R2); (b) conexões criadas pela 004 têm `base64: false` e `groupsIgnore: true`: não recebem
imagem nem grupos até desconectar e parear de novo (nova instância). Isso é limite declarado
(README, `docs/whatsapp-pairing.md`, `docs/validacao-final.md`); reconfigurar instância viva
(`/webhook/set`, `/settings/set`) foi descartado (duas chamadas novas, falhas parciais, sem requisito).
O log da Evolution imprime a mensagem (`console.log(messageRaw)`), mas o filtro de saída da 001
(`infra/evolution/log-guard.mjs`) não repassa nenhum byte do processo: coberto por SC-007.

## R2. Tamanho máximo do aviso (pergunta do PO)

Hoje: 5 MB na rota do aviso, 16 KB nas demais. Imagem de 2 MB vira 2,67 MB em base64; vídeo de até
16 MB (limite do WhatsApp para vídeo comum), 21,4 MB. **Decisão: 24 MB só na rota do aviso**
(`app.ts`), demais rotas inalteradas. Corpo maior: `413` (código estável da 004), nada guardado nem
contado; a Evolution tenta 3 vezes e desiste. Limite declarado: documentos acima de cerca de 17 MB
não geram mensagem. Antes da leitura do corpo o segredo do aviso já é conferido (004), então só a
Evolution alcança o limite maior.

## R3. Nome do grupo e envio (verificado na 2.3.8)

- `messages.upsert` de grupo traz `key.participant` e `pushName` do autor, **não** o nome do grupo.
  `GET /group/findGroupInfos/{n}?groupJid=` devolve `subject` (`findGroup`). Só funciona com
  `groupsIgnore: false`, que a 004 fixava em `true`.
- `POST /message/sendText/{n}` `{number, text}` devolve a mensagem preparada: `key.id` é o
  identificador que depois volta no aviso (`prepareMessage`). `SEND_MESSAGE` não está nos eventos
  assinados; mensagens enviadas pelo socket também podem chegar como `messages.upsert` com
  `fromMe: true` (reconciliação, R8).
- `remoteJid` `@lid` é trocado por `remoteJidAlt` pela própria Evolution; JIDs que não terminam em
  `@s.whatsapp.net` ou `@g.us` (status, canais) não são conversa.

**Decisão**: nome do grupo obtido por `findGroupInfos` (prazo 3 s, falha ignorada) depois de
guardar a mensagem, quando o nome falta ou tem mais de 1 hora; o nome sai de `subject` e nada mais
da resposta é lido.

## R4. "Sem intervalo observável" (pergunta do PO)

Mecanismo: **uma transação** por aviso de mensagem. Ordem fixa de travas em toda a aplicação:
conta (`FOR SHARE` na coleta, `FOR NO KEY UPDATE` em quem a altera) → acesso → linha de `connection`
(`FOR UPDATE`). Dentro dela, na coleta: conferir vínculo `linked` com o nome do aviso, aceite na
versão vigente, conta ativa, dono existente, horário bruto >= `collect_from` e quota; gravar. Quem muda
qualquer dessas condições (`beginEnding`, `beginLink`, aceite, desativação, reativação, selagem,
apagar tudo, retenção) toma a trava conflitante: ou termina antes (a coleta vê o novo estado) ou depois
(a mensagem já está guardada e é alcançada pela mudança). Não há leitura da condição fora da
transação que grava. O vínculo `ending` não coleta (só conta): a redefinição já o colocou assim antes
de selar, então mensagem concorrente fica selada ou não é guardada (US2.5). Testado com pausa
injetada no armazenamento real (R9).

## R5. Selagem sem reescrever linhas

Cada linha de conteúdo carrega `seal` = valor de `connection.seal` quando foi gravada. Toda leitura
exige `seal = connection.seal`. Selar = `seal + 1` na linha da conexão, na **mesma transação** que
grava a senha provisória (`replacePassword`): um só `COMMIT`, tudo ou nada (Auditor 1). Efeitos:
ilegível por qualquer rota, inclusive por identificador conhecido (a consulta nunca casa); apagado
pela retenção normal (não depende de `seal`); a nova sessão começa vazia; custo O(1). "Apagar todo o
histórico" soma `seal + 1` e grava `erase_seal = seal`: tudo com `seal < erase_seal` fica ilegível
na hora e é apagado em lotes pelo descarte periódico, selado ou não. A unicidade de contato,
conversa e mensagem inclui `seal`, para o novo conteúdo não colidir com o selado. A troca da própria
senha e `admin:recover` não passam o instante de selagem.

## R6. Falha entre selar e gravar a senha (Auditor 1)

O encerramento do vínculo (004) ocorre antes, na integração e fora da transação, e não é desfeito.
Selagem e senha estão na mesma transação, então falha (acesso do administrador vencido, armazenamento
fora, falha injetada entre as duas instruções) desfaz as duas. Estado final de US2.9: sem vínculo,
senha antiga valendo, `seal` igual, conteúdo legível, coleta parada (não há vínculo `linked`) até
novo pareamento; o pareamento novo repete a confirmação ampliada (aceite) e `collect_from` recomeça.

## R7. Imagem no banco (Auditor 4)

- Metadados na linha da mensagem (`media_state`, `media_reason`, `image_mime`, `image_bytes`,
  `image_width`, `image_height`); o arquivo em `image_file(message_id, data bytea)`, tabela à parte e
  lida somente pela rota da imagem. Nenhuma listagem seleciona ou junta `image_file`; o PostgreSQL
  guarda `bytea` grande fora da linha, então listas não leem imagens. Sem volume novo: os dados vão
  ao volume `appdb_data` existente; o teto é 200 MB por conexão, soma de `image_bytes` na transação
  de coleta (travada, sem corrida).
- SC-010 inclui 200 imagens sintéticas de 100 KB na mesma conexão (20 MB) para provar que a lista
  não é afetada.
- **Cabeçalho sem biblioteca** (constitution VI): `image-header.ts` com cerca de 80 linhas lê só o
  começo do arquivo. JPEG: assinatura `FFD8FF` e marcadores até `SOF0..SOF15` (menos `C4`, `C8`,
  `CC`) para altura e largura. PNG: assinatura de 8 bytes e `IHDR`. WebP: `RIFF....WEBP` e o primeiro
  bloco `VP8 `, `VP8L` ou `VP8X`; `VP8X` com o bit de animação, ou bloco `ANIM`/`ANMF`, é animado
  (vira figurinha, sem arquivo). Tipo declarado diferente do detectado: `not_image`. Acima de
  4.096 x 4.096: `dimensions`. Nada é decodificado; o tamanho é conferido sobre o base64 antes de
  decodificar (`too_large`). Alternativa descartada: biblioteca de imagem (dependência sem requisito).
- Entrega: `Content-Type` do tipo detectado (somente `image/jpeg|png|webp`), `X-Content-Type-Options:
  nosniff`, `Content-Disposition: inline; filename="image"`, `Content-Security-Policy:
  default-src 'none'; sandbox`, `Cache-Control: no-store`. A tela busca com `x-account-name`
  (`fetch` e URL de objeto), pois `<img src>` não envia cabeçalho.

## R8. Resposta manual

- Linha da mensagem nasce `sending` com `send_key` (24 h); unicidade `(connection_id, seal, send_key)`
  decide quem aciona a integração (insert condicional, depois `UPDATE ... WHERE state` para repetir
  uma `failed`). Mesma chave, texto igual: devolve a linha existente sem acionar; texto diferente:
  `409 SEND_KEY_REUSED`.
- **Chave de envio**: coluna `send_key`/`send_key_at` da própria mensagem; o descarte periódico a
  anula após 24 h (`UPDATE ... SET send_key = NULL`) e ela some com a mensagem (retenção, apagar tudo)
  por ser coluna da linha. A selagem a invalida sem reescrita (unicidade inclui `seal`). Não é dado
  pessoal (UUID gerado pela tela).
- Confirmação: `UPDATE ... WHERE id = $1 AND seal = connection.seal AND connection.link_name = $nome`
  grava `sent` e o identificador devolvido; se a condição falha (selada, vínculo substituído), a linha
  é apagada: não fica em caixa selada nem em vínculo posterior (US4.7). Aviso `fromMe` com o mesmo
  identificador que chegou antes: a confirmação apaga a linha duplicada do aviso na mesma transação
  (resulta uma só). Chegou depois: `ON CONFLICT DO NOTHING`.
- Sem resposta no prazo: `unconfirmed`. Um aviso `fromMe` de texto igual na mesma conversa adota a
  linha `unconfirmed` mais antiga (até 10 minutos) em vez de criar outra; limite aceito: o mesmo
  texto digitado no celular nesse intervalo se funde com ela.
- Linha `sending` esquecida (reinício do processo): o descarte periódico a passa a `unconfirmed`
  depois de 2 minutos.
- Limite de 20 por minuto por conexão: janela deslizante **em memória** (um só processo, como a
  trava da 004); reinício zera. Recusa por limite entra na janela; recusa por validação e repetição
  de chave existente não.

## R9. Testes de concorrência determinísticos (Auditor 2)

`PostgresStorage` aceita `hooks?: { at(point): Promise<void> | void }` (somente testes), chamado
dentro da transação logo depois das travas, em pontos nomeados (`collect:locked`, `seal:locked`,
`seal:before-commit`, `deactivate:locked`). O teste pausa a coleta em `collect:locked`, dispara a
redefinição, espera (consulta a `pg_stat_activity`, `wait_event_type = 'Lock'`) o segundo comando
bloquear, solta a pausa e confere o estado final; repete com a redefinição pausada. Igual para
desativação (US2.8). A falha entre selagem e senha lança em `seal:before-commit` (US2.9, Auditor 1).
Nenhum teste depende de tempo. Os testes sem Docker usam `fake-inbox.ts`, que reproduz as regras (não
as travas).

## R10. Varredura de logs, SC-007 (Auditor 3)

Cenário novo `caixa-de-entrada` (Evolution real, sem número), com sentinelas únicas por execução
(`SENTINELA-TXT-<hex>`, `SENTINELA-NOME-<hex>`, número de 12 dígitos aleatório): avisos sintéticos
com texto, nome, número e imagem entram no backend; a plataforma pede à Evolution real o envio a uma
instância não conectada (o texto e o número atravessam a Evolution e ela falha) e o nome de um grupo
sintético (`findGroupInfos`). Erros forçados, todos com as sentinelas no corpo ou na instrução:
violação de unicidade (`INSERT` duplicado por `psql` como `app_backend`), `503` (appdb parado),
aviso malformado (`400`), corpo acima do limite (`413`) e aviso de instância sem vínculo (`404`).
`expectCleanLogs` (hoje procura segredos) passa a receber as sentinelas e varre `appdb`, `backend`,
`web` (nginx), `evolution` e `postgres`. Os testes sem Docker repetem a varredura sobre a saída do
backend e do armazenamento falso (`safe-errors.test.ts`).

## R11. Retenção e `check:retention` (Auditor 6)

`check-retention.mjs` ganha: etapa 5; tabelas, índices e colunas novos no inventário declarado;
valores válidos (origem, tipo, estados, motivos, `retention_days` de 1 a 180); contagens de
`message`, `conversation`, `contact`, `image_file`; **linhas vencidas** (`at` mais antigo que o prazo
da conexão mais 1 hora), conversas sem mensagem e contatos sem conversa reprovam. Funções puras
exportadas (`inventoryProblems`, `rowProblems`) permitem teste sem Docker (saída simulada) e teste
contra o PostgreSQL real em `test:storage` (inventário da estrutura migrada = declarado; tabela e
coluna extras reprovam; linhas inseridas com `at` no passado simulam o relógio). O que o comando não
prova (resíduo físico, `evolution_instances`, celular) fica em `docs/architecture.md` e
`docs/validacao-final.md`.

## R12. Descartes e intervalos

Descarte periódico a cada 60 s e na subida (`InboxPurgeService`): por conexão, uma transação por lote
de até 1.000 linhas, com a linha da conexão travada (`FOR UPDATE`, evita apagar conversa em uso):
vencidas (`at`), `seal < erase_seal`, depois conversas sem mensagem e contatos sem conversa; anula
chaves de envio de mais de 24 h; passa `sending` esquecida a `unconfirmed`. Cada chamada ao
armazenamento respeita o prazo de 3,5 s. Cobre "1 hora" e "5 minutos depois de voltar" com folga.
