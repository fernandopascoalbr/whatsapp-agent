# Relatório: 005-inbox

Branch `feat/005-inbox`. Revisão do Tech Lead: pendente (esta etapa só fecha o relatório).
Tarefas: 59 de 59 concluídas (`specs/005-inbox/tasks.md`).

## O que foi entregue

Caixa de entrada por conexão de WhatsApp, para leitura, resposta manual e retenção.

- Conversas individuais e de grupo, com contatos, mídias (imagens guardadas; demais tipos guardam tipo,
  tamanho e legenda) e nomes de grupo, somente para leitura.
- Aceite por conexão antes de qualquer coleta de conteúdo. Conexões existentes aceitam na caixa de entrada;
  a confirmação de pareamento vale como aceite nas novas.
- Resposta manual só em conversa individual, texto até 4.096 caracteres, idempotente, com estado
  "enviada" somente após confirmação da Evolution API. Sem reenvio automático.
- Retenção por conexão (1 a 180 dias, padrão 30), com descarte a cada 60 s e conteúdo vencido ilegível
  na hora.
- Redefinição de senha sela o conteúdo já guardado (ilegível a todos, apagado no prazo normal); a nova
  sessão começa vazia, com aviso de redefinição.
- Obrigações herdadas da 004 resolvidas: histórico selado ao redefinir a senha e coleta reavaliada em
  conta desativada (conta desativada não guarda conteúdo novo; avisos continuam contados).
- Cenários novos: `caixa-de-entrada` (Evolution real), sentinelas de vazamento de log e `atualizacao-004`.

## Decisões

Texto e motivo em `docs/decisoes.md` (linhas da 005, de 2026-12-06).

## Testes

Detalhes em `specs/005-inbox/quickstart.md`. Todos com código 0 no commit `f2255bb` ou posterior.

| Comando | Resultado |
|---|---|
| `pnpm verify` | código 0: infra 427, web 322, browser 295 |
| `pnpm test:storage` | código 0 |
| `pnpm verify:real` | código 0 |

Os testes usam simulações da Evolution API e dos provedores de IA; o `verify:real` roda contra a
Evolution real com dados sintéticos e varre os logs de todos os serviços.

## Desvios e limites

- Envio com instância não conectada responde 409 `SESSION_NOT_CONNECTED` (antes a rota devolvia 404 sem
  vínculo conectado). Esse código ainda não está em `docs/decisoes.md`; registrar na revisão.
- Redefinição de senha preserva o aceite e para a coleta até novo pareamento (a 004 encerra o vínculo na
  integração e a 005 não o desfaz). Estado final: sem vínculo, conteúdo legível, coleta parada.
- Correção em `infra/verify/scenarios/common.mjs` (commit `f2255bb`): os avisos `messages.upsert` dos
  cenários antigos passam a ser válidos (chave com identificador, `fromMe: false`, remetente sintético,
  tipo e horário), para serem contados sem coleta, já que nenhuma conta aceitou a coleta. Antes, o aviso
  de teste não tinha a forma de mensagem.
- Imagem: até 4.096x4.096 e 2 MB; documentos acima de cerca de 17 MB não geram mensagem (corpo de aviso
  até 24 MB, acima disso 413).
- Conexões da 004 só recebem imagem e grupos depois de desconectar e parear de novo (limite declarado).
- Atualização da tela por consulta periódica (até 10 s); edição e "apagar para todos" não refletidos;
  sem busca.
- Resíduo físico declarado: o que `pnpm check:retention` não prova (resíduo físico e
  `evolution_instances`) está em `docs/architecture.md`.

## Pendências humanas

Registradas em `docs/validacao-final.md` (itens da 005, não marcados):

- Revisão jurídica e de base legal (LGPD) de guardar conteúdo de terceiros antes de qualquer uso real.
- Receber e responder com número real (SC-008, roteiro "Caixa de entrada com mensagens reais").
- Retenção no uso real: conteúdo vencido some na hora e é apagado em até 1 hora (SC-005).
- Histórico selado após redefinir a senha de uma conta real (FR-010, passo 7).
- Resíduo físico e identificadores em `evolution_instances` após `env:clean` ou remoção de instância (FR-022).
- Revisão humana dos textos em inglês e espanhol e do glossário (FR-020, FR-021).
- Grupos e imagens após novo pareamento de uma conexão da 004 (passos 3 e 4 do roteiro).
- Limpeza de volumes e imagens desta feature com `COMPOSE_PROJECT_NAME` próprio; não tocar em `whatsapp-agent_*`.

Seguem abertas as pendências anteriores (001, 002, 003, 004) listadas no mesmo arquivo.

## Roadmap

`docs/roadmap.md` marca a 005 como concluída desde `f2255bb`. 006-ai-agent segue pendente.
