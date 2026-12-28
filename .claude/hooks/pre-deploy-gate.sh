#!/usr/bin/env bash
# PreToolUse hook (Bash).
# Antes de qualquer publicação (wrangler deploy / npm run deploy / wrangler versions upload)
# corre lint, typecheck, testes e auditoria de dependências.
#  - Se algo falhar  -> bloqueia a publicação (exit 2) e mostra o motivo.
#  - Se tudo passar  -> pede confirmação explícita ao utilizador ("ask"),
#                       com o resumo das verificações.
set -uo pipefail

input=$(cat)
if ! command -v jq >/dev/null 2>&1; then
  # Sem jq não conseguimos analisar o comando: só bloqueia se parecer uma publicação.
  if printf '%s' "$input" | grep -q 'deploy\|versions upload'; then
    echo "Publicação bloqueada: 'jq' não está instalado, o pre-deploy gate não pode correr." >&2
    exit 2
  fi
  exit 0
fi
cmd=$(printf '%s' "$input" | jq -r '.tool_input.command // empty')
[ -z "$cmd" ] && exit 0

# Junta as linhas partidas com "\", tal como a shell, e ignora "2>&1".
cmd=${cmd//$'\\\n'/}
cmd=${cmd//2>&1/}

# Um filtro de texto não apanha tudo (scripts, variáveis): é uma rede de
# segurança contra enganos, além das permissões normais.
deploy_re='wrangler[^[:space:]]*([[:space:]]+[^[:space:]]+)*[[:space:]]+(deploy|versions([[:space:]]+[^[:space:]]+)*[[:space:]]+(upload|deploy))([[:space:]<>]|$)'
deploy_re+='|(npm|pnpm|yarn|bun)([[:space:]]+[^[:space:]]+)*[[:space:]]+deploy([[:space:]<>]|$)'

# Só estas formas exatas de dry-run ficam isentas; qualquer variação corre as
# verificações. Cada subcomando é avaliado em separado.
dry_run_re='^[[:space:]]*((npx[[:space:]]+)?wrangler[[:space:]]+deploy[[:space:]]+--dry-run([[:space:]]+--outdir[[:space:]]+[A-Za-z0-9_./][A-Za-z0-9_./-]*)?|npm[[:space:]]+run[[:space:]]+deploy[[:space:]]+--[[:space:]]+--dry-run)[[:space:]]*$'

# Retira só os subcomandos isentos e avalia o resto, parte a parte e também
# junto: um separador dentro de aspas ou de $(...) parte um comando a meio.
is_deploy=0
rest=''
while IFS= read -r part; do
  printf '%s\n' "$part" | grep -Eq "$dry_run_re" && continue
  # Sem aspas nem "\", para 'wrangler "deploy"' também ser reconhecido
  plain=$(printf '%s' "$part" | tr -d "\"'\\\\")
  rest+=" $plain"
  printf '%s\n' "$plain" | grep -Eq "$deploy_re" && is_deploy=1
done < <(printf '%s\n' "$cmd" | tr ';&|()`' '\n')
printf '%s\n' "$rest" | grep -Eq "$deploy_re" && is_deploy=1
[ "$is_deploy" -eq 0 ] && exit 0

cd "${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel)}" || exit 2

fail=""
summary=""
run_check() {
  local label="$1"; shift
  local out
  if out=$("$@" 2>&1); then
    summary+="✅ $label"$'\n'
  else
    summary+="❌ $label"$'\n'
    fail+="--- $label ---"$'\n'"$(printf '%s' "$out" | tail -n 30)"$'\n'
  fi
}

if [ ! -d node_modules ]; then
  echo "Publicação bloqueada: dependências não instaladas (corre 'npm ci' primeiro)." >&2
  exit 2
fi

run_check "Lint (eslint)"                          npx --no-install eslint .
run_check "Typecheck (tsc -b)"                     npx --no-install tsc -b
run_check "Testes (vitest)"                        npx --no-install vitest run
run_check "Auditoria npm (produção, nível high+)"  npm audit --omit=dev --audit-level=high

if [ -n "$fail" ]; then
  {
    echo "Publicação BLOQUEADA pelo pre-deploy gate:"
    printf '%s' "$summary"
    echo
    printf '%s' "$fail" | head -c 6000
  } >&2
  exit 2
fi

reason="Pre-deploy gate: verificações automáticas passaram:"$'\n'"$summary"
reason+="Lembrete: a revisão de segurança do código (/security-review) deve ter sido feita e mostrada ao utilizador antes de publicar."
jq -n --arg r "$reason" '{
  hookSpecificOutput: {
    hookEventName: "PreToolUse",
    permissionDecision: "ask",
    permissionDecisionReason: $r
  }
}'
exit 0
