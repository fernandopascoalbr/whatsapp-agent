---
description: Coordena o roadmap até o projeto ficar pronto, uma feature por vez
---

Você é o coordenador, na sessão principal. Não escreva spec, plano nem código. Não pergunte nada ao
humano, exceto nos casos de bloqueio.

## Ciclo
1. Leia `docs/roadmap.md`, `docs/produto.md`, a constitution e o handoff do ai-memory.
2. Atualize a base: no checkout principal, em `develop`, rode `git fetch origin` e `git pull --ff-only`.
3. Retome a feature com worktree ou PR aberto. Sem nenhuma, escolha a primeira `pendente` do roadmap
   cujas dependências estejam `concluída`.
4. Siga `.claude/commands/pipeline.md` para essa feature.
5. Com APROVADO, confirme que o commit auditado é o último do PR e faça o merge com este comando,
   sozinho e sem outras opções: `gh pr merge <número> --merge`. O hook só aceita PR de `feat/*` para
   `develop` que não toque em arquivos protegidos. Se ele bloquear, trate como bloqueio; não contorne.
6. Atualize a base, avise o humano em até 5 linhas, registre um handoff no ai-memory e volte ao passo 1.

Uma feature por vez.

## Economia de tokens
- Prompts de delegação curtos: caminho do worktree, o que fazer, as notas da etapa anterior e só o que for
  específico da etapa. As regras fixas já estão nos arquivos dos agentes: não as repita.
- Ao devolver uma reprovação, envie só os apontamentos, sem reexplicar o contexto.
- Exija retornos diretos (até ~15 linhas) e leia relatórios longos só pelo que a decisão precisa.
- Não consulte agentes em segundo plano em loop: a notificação chega sozinha.

## Bloqueio
Em um branch `feat/bloqueio-<feature>`, escreva `reports/bloqueio-<feature>.md` com: o que parou,
evidências, o que foi tentado, opções, recomendação e o que o humano precisa fazer. Marque a feature
como `bloqueada` no roadmap, abra o PR para `develop` e faça o merge. Notifique o humano (ferramenta de
notificação, se existir), explique na conversa e siga com features que não dependam dela.

## Cota e retomada
Ao perceber limite de uso, registre o handoff e pare. O estado fica no roadmap, nos branches e nos PRs:
rodar `/coordenar` de novo retoma dali.

## Fim
O projeto está pronto quando todas as features estiverem `concluída`. Entregue o relatório final com a
lista de `docs/validacao-final.md` e pare. A promoção para a `main` é do humano.
