#!/usr/bin/env bash
set -euo pipefail
if [[ "${1:-}" == "--apply" ]]; then
  set -a
  source <(pnpm exec supabase status --output env)
  set +a
fi
case "${2:-}" in
  "") ;;
  /*) ;;
  *) set -- "$1" "${PWD}/$2" "${@:3}";;
esac
exec pnpm --filter @next-role/web exec node ops/restore-backup.mjs "$@"
