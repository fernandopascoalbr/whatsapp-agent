# Research: Agente de IA

## R1. Chave de cifra dos tokens (Auditor 1)

Constitution I: "chave fora do local onde os dados são armazenados". Padrão da casa: segredo no `.env`, entregue por
`compose.yaml` ao serviço que precisa, validado por `preflight.mjs`, procurado por `check:secrets`.
**Decisão**: `AI_TOKEN_KEY` = 64 hexadecimais; só o `backend` a recebe (o `appdb` não). AES-256-GCM, nonce
aleatório de 12 bytes por gravação, dado autenticado `account_id|provedor`, prefixo de versão `v1` para rotação futura.
`env:rotate` **não** a rotaciona (só a senha do appdb); trocá-la manualmente invalida os tokens (reentrada pela dona).
**Opcional no boot**: `loadConfig` não a exige (a 005 já está em uso sem ela); ausente ou malformada, o backend sobe,
registra uma linha constante e a função de token responde `503 AI_KEY_MISSING`. Alternativas descartadas: chave
derivada de `APP_DB_PASSWORD` (mesmo ciclo de vida do banco, falha a exigência), segredo em volume (junto dos
dados), pgcrypto (a chave passaria pelo banco e seus logs), biblioteca de criptografia (constitution VI).

## R2. Serializador da avaliação (Auditor 2)

005 R4 já provou "sem intervalo observável" com `FOR SHARE` na conta e `FOR UPDATE` na conexão. A 006 reutiliza a
mesma ordem (conta, acesso, conexão), então coleta, selagem, desativação e agente não podem se cruzar em ordem
inversa (sem impasse). Chamada ao provedor (até 30 s) **nunca** segura trava: por isso são três transações curtas e
o contador `rule_version` detecta mudança ocorrida no intervalo. Alternativa descartada: trava de aconselhamento
(`pg_advisory_lock`) durante a chamada (conexão do pool presa por 30 s, impasse com a coleta).
Teste de corrida determinístico: hooks `beforeCommit`/`afterLock` injetados no repositório (padrão `inbox-harness.ts`
da 005), sem `sleep`.

## R3. Tetos de 6 e 30 por hora

Contagem de `agent_run` com `call_started_at >= agora - 1 h` por `conversation_id` e por `connection_id`, feita e
registrada dentro da transação travada de `beginCall`: a trava da conexão serializa os concorrentes, logo o teto nunca é
excedido (SC-008). Índices parciais em `call_started_at`. O relógio é injetado. O teto conta chamadas iniciadas
(FR-012), inclusive `failed` e `cancelled` depois da chamada.

## R4. Idempotência

Um gatilho gera no máximo uma execução (`waiting` único por conversa e `trigger_message_id` único). `id` da execução
é a chave de envio da 005 (`message_send_key` único): reprocessar ou aprovar duas vezes nunca gera duas mensagens.
`beginDispatch` é a única transição para `dispatching`; a segunda chamada recebe recusa.

## R5. Validação do token (FR-001)

Anthropic: `GET /v1/models?limit=1` com `x-api-key` e `anthropic-version`. OpenAI: `GET /v1/models` com
`Authorization: Bearer`. Nenhum conteúdo de conversa; 401/403 = recusado; falha de rede, prazo ou 5xx = inalcançável;
nada é gravado em nenhum dos dois casos. O modelo não é validado além do que o provedor aceitar (premissa do spec).
Formatos de chamada de redação: `contracts/provider.md`.

## R6. Contexto enviado e injeção de prompt

Só mensagens `kind = 'text'` (e a legenda do gatilho de imagem); `origin = 'received'` vira "contato", demais vira "eu".
Sem nomes, números, mídia ou grupos. Mensagem de mídia sem legenda no histórico é omitida (FR-008 vence a frase
"marcador de tipo" da Clarification, que vale só para a exibição na tela). O prompt da dona e a regra fixa vão como
instrução de sistema; o conteúdo do contato vai só como turnos de usuário. Sem ferramentas nem funções.

## R7. Marca de contato manual por número

Chave `(connection_id, number)` sem FK para o contato: a marca sobrevive à selagem da 005 (o contato novo do mesmo
número continua manual), o que evita que uma redefinição de senha faça o agente responder a quem a dona marcou.
O descarte apaga a marca quando **nenhum** contato daquele número resta na conexão (FR-013, SC-006); "apagar tudo"
apaga as marcas da conexão. `check:retention` reprova marca sem contato.

## R8. Pausa e retomada

`paused_reason`: `auth` (provedor recusou o token) e `token_unreadable` (chave trocada ou ausente; estende "sem token"
de FR-005). Retomar = salvar token válido (ou reentrada) e confirmar na tela; grava novo `active_from` (US2.5).
Trocar o modelo não pausa nem invalida rascunho (edge case do spec). Mudar o modo para automático não invalida rascunhos
pendentes (FR-021 só lista desligar, pausar, trocar de provedor, remover token e perder aceite).

## R9. Prazos somados da aprovação

`beginDispatch` 3,5 s, depois o envio da 005 (39 s, plan 005): a tela usa o mesmo prazo de 45 s; o teste reprova
soma acima de 45.
