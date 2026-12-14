#!/usr/bin/env bash
set -euo pipefail
case "${1:-}" in
  apply|verify)
    set -a
    source <(pnpm exec supabase status --output env)
    set +a;;
esac
if [[ $# -lt 3 ]]; then
  printf 'pnpm ops:notion <extract|dry-run|apply|verify|apply-hosted|verify-hosted|web-batch|web-archives> 설정.json 스냅샷.json [소유자-UUID] [승인한 digest] [호스팅 ref]\n' >&2
  exit 1
fi
abs() { case "$1" in /*) printf '%s' "$1";; *) printf '%s/%s' "$PWD" "$1";; esac; }
if [[ ( "$1" == web-batch || "$1" == web-archives ) && $# -ge 4 ]]; then
  set -- "$1" "$2" "$3" "$(abs "$4")"
fi
exec pnpm --filter @next-role/web exec node ops/notion.mjs "$1" "$(abs "$2")" "$(abs "$3")" "${@:4}"
