#!/usr/bin/env bash
# The whole product in a real browser: real API, real PostgreSQL, production web build, empty database.
# Usage (from apps/web):  npm run test:browser      needs docker, node, openssl and curl
# Everything it starts is local and is removed at the end. It never uses a shared database.
# Local stand-ins: file storage, GitHub, legal text, and the bot check in its development mode.
set -euo pipefail
cd "$(dirname "$0")/.."
WEB="$PWD"; API="$WEB/../api"
DB_PORT="${E2E_DB_PORT:-15570}"; API_PORT="${E2E_API_PORT:-3111}"; WEB_PORT="${E2E_WEB_PORT:-3247}"; STORE_PORT="${E2E_STORE_PORT:-3192}"; GITHUB_PORT="${E2E_GITHUB_PORT:-3193}"
E2E_WORK="$(mktemp -d)"
export E2E_WORK E2E_DB_CONTAINER="bbt-e2e-$$" E2E_WEB="http://localhost:$WEB_PORT" E2E_STORE="http://127.0.0.1:$STORE_PORT"
PIDS=()
cleanup() {
  local code=$?
  for p in "${PIDS[@]}"; do kill "$p" 2>/dev/null || true; done
  docker rm -f "$E2E_DB_CONTAINER" >/dev/null 2>&1 || true
  echo "Screenshots and logs: $E2E_WORK"
  exit "$code"
}
trap cleanup EXIT
step() { printf '\n== %s\n' "$*"; }
answers() { for _ in $(seq 1 60); do curl -s -o /dev/null "$1" && return 0; sleep 1; done; echo "No answer from $1"; return 1; }
for p in "$DB_PORT" "$API_PORT" "$WEB_PORT" "$STORE_PORT" "$GITHUB_PORT"; do
  if (exec 3<>"/dev/tcp/127.0.0.1/$p") 2>/dev/null; then echo "Port $p is in use. Set another one with E2E_*_PORT."; exit 1; fi
done

step "browser"
# Outside the repository, and without the workspace settings "npm run" passes on.
(cd "$E2E_WORK" && echo '{}' >package.json && env -i PATH="$PATH" HOME="$HOME" npm install --no-audit --no-fund --loglevel=error playwright-core@1.64.0 >/dev/null)
# Its own folder: Playwright's installer deletes builds it thinks nobody uses, and other projects share the default one.
export PLAYWRIGHT_BROWSERS_PATH="${XDG_CACHE_HOME:-$HOME/.cache}/bbt-e2e-browsers" PLAYWRIGHT_SKIP_BROWSER_GC=1
node "$E2E_WORK/node_modules/playwright-core/cli.js" install chromium-headless-shell

step "empty database, every migration, the restricted runtime role"
SUPER_PW="$(openssl rand -hex 16)"; APP_PW="$(openssl rand -hex 16)"
docker run -d --rm --name "$E2E_DB_CONTAINER" -e POSTGRES_PASSWORD="$SUPER_PW" -e POSTGRES_DB=bbt -p "127.0.0.1:$DB_PORT:5432" postgres:16-alpine >/dev/null
# The image restarts once while it sets itself up; only the final server listens on TCP.
for _ in $(seq 1 60); do docker exec "$E2E_DB_CONTAINER" pg_isready -h 127.0.0.1 -U postgres -d bbt >/dev/null 2>&1 && break; sleep 1; done
SUPER="postgresql://postgres:$SUPER_PW@127.0.0.1:$DB_PORT/bbt?schema=bbt_core"
(cd "$API" && DATABASE_URL="$SUPER" DIRECT_DATABASE_URL="$SUPER" npx prisma migrate deploy >"$E2E_WORK/migrate.log" 2>&1) || { tail -20 "$E2E_WORK/migrate.log"; exit 1; }
docker exec "$E2E_DB_CONTAINER" psql -v ON_ERROR_STOP=1 -q -U postgres -d bbt -c "CREATE ROLE bbt_live_app LOGIN PASSWORD '$APP_PW' NOSUPERUSER NOBYPASSRLS IN ROLE bbt_app_runtime;"

step "build and start"
mkdir -p "$E2E_WORK/legal" "$E2E_WORK/dl" "$E2E_WORK/prof"
for d in terms privacy; do printf 'version: test-1\n# Test %s\n\nPlaceholder text used only by the automated check.\n' "$d" >"$E2E_WORK/legal/$d.md"; done
node e2e/stand-ins.mjs "$STORE_PORT" "$GITHUB_PORT" >"$E2E_WORK/stand-ins.log" 2>&1 & PIDS+=($!)
(cd "$API" && npx nest build)
APP="postgresql://bbt_live_app:$APP_PW@127.0.0.1:$DB_PORT/bbt?schema=bbt_core"
# Shell values win over .env, so no real service is reached.
(cd "$API" && exec env DATABASE_URL="$APP" DIRECT_DATABASE_URL="$APP" PORT="$API_PORT" NODE_ENV=development APP_URL="$E2E_WEB" FRONTEND_URL="$E2E_WEB" \
  TOTP_ENCRYPTION_KEY="$(openssl rand -base64 32)" TURNSTILE_SECRET_KEY= SMTP_HOST= LEGAL_DIR="$E2E_WORK/legal" SECURITY_CONTACT_EMAIL=security@example.test \
  GITHUB_API_URL="http://127.0.0.1:$GITHUB_PORT" R2_ENDPOINT="$E2E_STORE" R2_BUCKET=e2e R2_ACCESS_KEY_ID=k R2_SECRET_ACCESS_KEY=s \
  node dist/main >"$E2E_WORK/api.log" 2>&1) & PIDS+=($!)
export API_URL="http://127.0.0.1:$API_PORT/api" NEXT_PUBLIC_TURNSTILE_SITE_KEY=
npx next build >"$E2E_WORK/web-build.log" 2>&1 || { tail -30 "$E2E_WORK/web-build.log"; exit 1; }
(exec node "$(node -p "require.resolve('next/dist/bin/next')")" start -p "$WEB_PORT" >"$E2E_WORK/web.log" 2>&1) & PIDS+=($!)
answers "http://127.0.0.1:$API_PORT/api/v1/public/legal"
answers "$E2E_WEB/"

for part in 1-setup 2-report 3-fix 4-rest; do
  step "$part"
  # One machine plays every person, so it would meet the per-address limits that people do not.
  docker exec "$E2E_DB_CONTAINER" psql -q -U postgres -d bbt -c "delete from bbt_core.rate_limit_buckets"
  node "e2e/$part.cjs"
done
step "ALL BROWSER CHECKS PASSED"
