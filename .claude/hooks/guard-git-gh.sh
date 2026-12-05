#!/usr/bin/env bash
# Bloqueia usos perigosos de git e gh. Exit 2 = bloqueia e explica ao Claude.
set -uo pipefail

block() { echo "BLOQUEADO pela política do projeto: $1. Peça ao humano se for realmente necessário." >&2; exit 2; }
command -v jq >/dev/null 2>&1 || block "jq ausente, não é possível validar o comando"
cmd="$(jq -r '.tool_input.command // ""')" || block "entrada do hook ilegível"

S='(^|[;&|(`[:space:]])'

# --- Evasões e acesso direto a credenciais/API ---
echo "$cmd" | grep -Eq "${S}(eval|bash -c|sh -c|zsh -c)" && block "execução indireta de shell"
echo "$cmd" | grep -Eq 'GH_TOKEN|GITHUB_TOKEN|gh auth token|api\.github\.com|security find' && block "acesso direto a token ou API do GitHub"

# --- merge: só o comando isolado, PR de feat/* para develop, sem arquivos protegidos ---
if echo "$cmd" | grep -Eq 'gh[[:space:]]+pr[[:space:]]+merge'; then
  re='^gh pr merge ([0-9]+) --merge$'
  [[ "$cmd" =~ $re ]] || block "merge só no formato exato: gh pr merge <número> --merge"
  n="${BASH_REMATCH[1]}"
  info="$(gh pr view "$n" --json baseRefName,headRefName,changedFiles,state,isDraft \
    --jq '[.baseRefName,.headRefName,.changedFiles,.state,.isDraft]|@tsv')" || block "não foi possível consultar o PR $n"
  IFS=$'\t' read -r base head total state draft <<<"$info"
  [ "$base" = "develop" ] || block "merge permitido somente para develop (destino: '$base')"
  [[ "$head" == feat/* ]] || block "merge permitido somente de feat/* (origem: '$head')"
  [ "$state" = "OPEN" ] && [ "$draft" = "false" ] || block "PR não está aberto e pronto"
  files="$(gh pr diff "$n" --name-only)" || block "não foi possível listar os arquivos do PR $n"
  [ -n "$files" ] && [ "$(echo "$files" | wc -l | tr -d ' ')" = "$total" ] || block "lista de arquivos do PR incompleta"
  echo "$files" | grep -Eq '(^|/)(\.claude/|CLAUDE\.md$)|^\.specify/memory/constitution\.md$' \
    && block "PR altera arquivos protegidos; o merge é do humano"
  exit 0
fi

# --- PR novo: destino sempre develop ---
if echo "$cmd" | grep -Eq "${S}gh[[:space:]]+pr[[:space:]]+create"; then
  echo "$cmd" | grep -Eq -- '--base[ =]develop([[:space:]]|$)' || block "PR deve usar --base develop"
  echo "$cmd" | grep -Eq -- '(--base[ =]|[[:space:]]-B[ =]?)(main|master)([[:space:]]|$)' && block "PR para main é do humano"
fi

# --- gh: somente subcomandos de PR (sem close, edit etc.) ---
if echo "$cmd" | grep -Eq "${S}gh[[:space:]]"; then
  bad="$(echo "$cmd" \
    | grep -Eo "${S}gh[[:space:]]+[^[:space:]]+([[:space:]]+[^[:space:]]+)?" \
    | sed -E 's/^[;&|(`[:space:]]*//' \
    | grep -Ev '^gh[[:space:]]+pr[[:space:]]+(create|view|list|status|checks|diff)$' || true)"
  [ -n "$bad" ] && block "gh não permitido: '$bad' (permitido: gh pr create/view/list/status/checks/diff)"
fi

# --- git: sem push destrutivo, sem push na main, sem mexer em remotes/config global ---
if echo "$cmd" | grep -Eq "${S}git[[:space:]]"; then
  cmd="$(echo "$cmd" | sed -E 's/git([[:space:]]+-C[[:space:]]+[^[:space:]]+)+/git/g')"
  echo "$cmd" | grep -Eq 'git[[:space:]]+push.*(--force|--mirror|--delete|--all|[[:space:]]-f([[:space:]]|$)|[[:space:]]\+)' && block "push forçado ou destrutivo"
  echo "$cmd" | grep -Eq 'git[[:space:]]+push.*[[:space:]:/](main|master|develop|HEAD)([[:space:]]|$)' && block "push para main/master/develop/HEAD (use origin <seu-branch>)"
  echo "$cmd" | grep -Eq 'git[[:space:]]+push[[:space:]]*($|[;&|])' && block "push sem branch explícito (use git push -u origin <branch>)"
  echo "$cmd" | grep -Eq 'git[[:space:]]+(remote|filter-branch|filter-repo|update-ref|config[[:space:]]+--global)' && block "comando git restrito"
  echo "$cmd" | grep -Eq 'git[[:space:]]+branch[[:space:]]+-D[[:space:]]+(main|master|develop)' && block "apagar main ou develop"
  echo "$cmd" | grep -Eq 'git[[:space:]]+(reset[[:space:]]+--hard|clean[[:space:]]+-[a-z]*f)' && block "comando destrutivo local"
fi

exit 0
