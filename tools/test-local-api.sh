#!/usr/bin/env bash
set -euo pipefail
# The Supabase-generated assignments contain disposable local keys. Do not log or commit them.
set -a
source <(pnpm exec supabase status --output env)
set +a
exec pnpm --filter @next-role/web exec vitest run src/platform/supabase-api.integration.test.ts
