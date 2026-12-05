#!/usr/bin/env bash
# Bloqueia usos perigosos de git e gh. Exit 2 = bloqueia e explica ao Claude.
set -uo pipefail

cmd="$(jq -r '.tool_input.command // ""')"
block() { echo "BLOQUEADO pela política do projeto: $1. Peça ao humano se for realmente necessário." >&2; exit 2; }

S='(^|[;&|(`[:space:]])'

# --- Evasões e acesso direto a credenciais/API ---
echo "$cmd" | grep -Eq "${S}(eval|bash -c|sh -c|zsh -c)" && block "execução indireta de shell"
echo "$cmd" | grep -Eq 'GH_TOKEN|GITHUB_TOKEN|gh auth token|api\.github\.com|security find' && block "acesso direto a token ou API do GitHub"

# --- gh: somente subcomandos de PR (sem merge, close, edit etc.) ---
if echo "$cmd" | grep -Eq "${S}gh[[:space:]]"; then
  bad="$(echo "$cmd" \
    | grep -Eo "${S}gh[[:space:]]+[^[:space:]]+([[:space:]]+[^[:space:]]+)?" \
    | sed -E 's/^[;&|(`[:space:]]*//' \
    | grep -Ev '^gh[[:space:]]+pr[[:space:]]+(create|view|list|status|checks|diff)$' || true)"
  [ -n "$bad" ] && block "gh não permitido: '$bad' (permitido: gh pr create/view/list/status/checks/diff)"
fi

# --- git: sem push destrutivo, sem push na main, sem mexer em remotes/config global ---
if echo "$cmd" | grep -Eq "${S}git[[:space:]]"; then
  echo "$cmd" | grep -Eq 'git[[:space:]]+push.*(--force|--mirror|--delete|--all|[[:space:]]-f([[:space:]]|$)|[[:space:]]\+)' && block "push forçado ou destrutivo"
  echo "$cmd" | grep -Eq 'git[[:space:]]+push.*[[:space:]:/](main|master|HEAD)([[:space:]]|$)' && block "push para main/master/HEAD (use origin <seu-branch>)"
  echo "$cmd" | grep -Eq 'git[[:space:]]+push[[:space:]]*($|[;&|])' && block "push sem branch explícito (use git push -u origin <branch>)"
  echo "$cmd" | grep -Eq 'git[[:space:]]+(remote|filter-branch|filter-repo|update-ref|config[[:space:]]+--global)' && block "comando git restrito"
  echo "$cmd" | grep -Eq 'git[[:space:]]+branch[[:space:]]+-D[[:space:]]+(main|master)' && block "apagar main"
  echo "$cmd" | grep -Eq 'git[[:space:]]+(reset[[:space:]]+--hard|clean[[:space:]]+-[a-z]*f)' && block "comando destrutivo local"
fi

exit 0
