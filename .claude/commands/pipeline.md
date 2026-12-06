---
description: Desenvolve uma feature do início ao PR auditado, sem aprovação humana
argument-hint: <id e descrição da feature>
---

Você é o orquestrador. Não escreva spec, plano nem código: delegue aos subagentes.

Feature: $ARGUMENTS

0. **Worktree**: `git fetch origin` e
   `git worktree add --no-track .worktrees/<feature> -b feat/<feature> origin/develop`.
   Se já existir, retome nele. Informe o caminho absoluto a todos os subagentes.
1. **PO**: delegue ao `po`.
2. **Auditor (SPEC)**: delegue ao `auditor`. Se REPROVADO, volte ao passo 1 (máximo 2 vezes).
3. **TL (PLANEJAR)**: se o analyze apontar problema de requisito, volte ao passo 1 (máximo 2 vezes).
4. **Dev**: delegue ao `dev` uma fase do `tasks.md` por vez (até ~7 tarefas; até ~4 nas de complexidade alta),
   sempre com um agente novo, até acabarem as tarefas. Fases só de documentação, textos ou relatório podem
   usar `model: haiku`; se o gate falhar ou o TL pedir ajustes nelas, refaça com o modelo padrão do `dev`.
   Retome um agente interrompido (SendMessage) só se houver trabalho não commitado; do contrário, agente novo.
5. **TL (REVISAR)**: se AJUSTES NECESSÁRIOS, volte ao passo 4 (máximo 3 ciclos).
6. **Relatório**: delegue ao `dev` escrever e commitar `reports/<feature>.md` (o que foi entregue,
   decisões, testes, pendências humanas) e marcar a feature como `concluída` em `docs/roadmap.md`.
7. **TL (ABRIR PR)**: destino `develop`.
8. **Auditor (ENTREGA)**: se REPROVADO, volte ao passo 4, atualize o branch do PR e audite de novo
   (máximo 3 ciclos).

Estourar qualquer limite, ou receber BLOQUEADO, encerra a feature como bloqueada.
Retorne: APROVADO (com número do PR e commit auditado) ou BLOQUEADO (com explicação).
Este comando não faz merge.
