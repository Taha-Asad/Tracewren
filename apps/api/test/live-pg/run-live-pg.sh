#!/usr/bin/env bash
# Reproducible live PostgreSQL verification for PRO-01 (audit #102 F2).
# Starts a throwaway postgres:16-alpine container on 127.0.0.1, applies every Prisma migration
# from an empty database, checks schema parity, runs the RLS checks as a non-superuser member of
# bbt_app_runtime, runs the BYP-002 integration suite, and always removes the container.
# Usage (from apps/api):  bash test/live-pg/run-live-pg.sh
# Never points at a shared database: every URL is built here for 127.0.0.1.
set -euo pipefail
cd "$(dirname "$0")/../.."

PORT="${LIVE_PG_PORT:-15544}"
NAME="bbt-live-pg-$$"
SUPER_PW="$(openssl rand -hex 16)"
APP_PW="$(openssl rand -hex 16)"
SUPER_URL="postgresql://postgres:${SUPER_PW}@127.0.0.1:${PORT}/bbt?schema=bbt_core"
APP_URL="postgresql://bbt_live_app:${APP_PW}@127.0.0.1:${PORT}/bbt?schema=bbt_core"
PSQL=(docker exec -i "$NAME" psql -v ON_ERROR_STOP=1 -q -U postgres -d bbt)

cleanup() { docker rm -f "$NAME" >/dev/null 2>&1 || true; }
trap cleanup EXIT

step() { printf '\n== %s\n' "$*"; }

step "start disposable postgres:16-alpine ($NAME on 127.0.0.1:$PORT)"
docker run -d --rm --name "$NAME" -e POSTGRES_PASSWORD="$SUPER_PW" -e POSTGRES_DB=bbt \
  -p "127.0.0.1:${PORT}:5432" postgres:16-alpine >/dev/null
for _ in $(seq 1 60); do docker exec "$NAME" pg_isready -U postgres -d bbt >/dev/null 2>&1 && break; sleep 1; done
sleep 1

# Shell values win over apps/api/.env for Prisma CLI and the app, so nothing reaches a remote DB.
export DATABASE_URL="$SUPER_URL" DIRECT_DATABASE_URL="$SUPER_URL"

step "prisma migrate deploy from an empty database"
npx prisma migrate deploy

step "prisma migrate deploy again (idempotent, nothing pending)"
npx prisma migrate deploy

step "schema parity: migrated database vs prisma/schema.prisma"
if npx prisma migrate diff --from-url "$SUPER_URL" --to-schema-datamodel prisma/schema.prisma --exit-code; then
  echo "PASS: no drift"
else
  echo "FAIL: migrated database differs from prisma/schema.prisma"; exit 1
fi

step "BYP-002 integration suite on its own database (it drops/recreates auth tables)"
BYP_URL="postgresql://postgres:${SUPER_PW}@127.0.0.1:${PORT}/bbt_byp002?schema=bbt_core"
"${PSQL[@]}" -c "CREATE DATABASE bbt_byp002;"
DATABASE_URL="$BYP_URL" DIRECT_DATABASE_URL="$BYP_URL" npx prisma migrate deploy >/dev/null
BYP002_DISPOSABLE_DATABASE_URL="$BYP_URL" npx vitest run -c vitest.config.e2e.ts test/auth-byp002-pg.e2e-spec.ts

step "seed two tenants and a runtime login role"
"${PSQL[@]}" < test/live-pg/seed-fixtures.sql
"${PSQL[@]}" -c "CREATE ROLE bbt_live_app LOGIN PASSWORD '${APP_PW}' NOSUPERUSER NOBYPASSRLS IN ROLE bbt_app_runtime;"

step "RLS checks as bbt_live_app -> SET ROLE bbt_app_runtime"
docker exec -i -e PGPASSWORD="$APP_PW" "$NAME" psql -v ON_ERROR_STOP=1 -q -h 127.0.0.1 -U bbt_live_app -d bbt \
  < test/live-pg/rls-checks.sql

if [[ "${LIVE_PG_RUNTIME_E2E:-1}" == "1" ]]; then
  step "runtime-role app suite (Nest app connected as bbt_live_app, FORCE RLS active)"
  LIVE_PG_APP_URL="$APP_URL" LIVE_PG_SUPER_URL="$SUPER_URL" \
    npx vitest run -c vitest.config.e2e.ts test/live-pg/runtime-role.e2e-spec.ts
  step "onboarding suite (BYP-005: Step-2 TOTP enrollment and Step-7 completion as bbt_live_app)"
  LIVE_PG_APP_URL="$APP_URL" LIVE_PG_SUPER_URL="$SUPER_URL" \
    npx vitest run -c vitest.config.e2e.ts test/live-pg/onboarding.e2e-spec.ts
  step "guest actions suite (GuestReportsService + AuditService as bbt_live_app)"
  LIVE_PG_APP_URL="$APP_URL" LIVE_PG_SUPER_URL="$SUPER_URL" \
    npx vitest run -c vitest.config.e2e.ts test/live-pg/guest-actions.e2e-spec.ts
  step "signed security.txt suite (SecurityTxtService + definer lookup as bbt_live_app)"
  LIVE_PG_APP_URL="$APP_URL" LIVE_PG_SUPER_URL="$SUPER_URL" \
    npx vitest run -c vitest.config.e2e.ts test/live-pg/security-txt.e2e-spec.ts
  step "lifecycle scheduler suite (FR-5.4 cron entrypoints + LifecycleCronService as bbt_live_app)"
  LIVE_PG_APP_URL="$APP_URL" LIVE_PG_SUPER_URL="$SUPER_URL" \
    npx vitest run -c vitest.config.e2e.ts test/live-pg/lifecycle-cron.e2e-spec.ts
  step "domain verification suite (FR-2.5 / BYP-004: real DNS for the published challenge, AuthService as bbt_live_app)"
  LIVE_PG_APP_URL="$APP_URL" LIVE_PG_SUPER_URL="$SUPER_URL" \
    npx vitest run -c vitest.config.e2e.ts test/live-pg/domain-verification.e2e-spec.ts
  step "core loop suite (triage -> fix -> failed retest -> second fix -> VERIFIED_INTERNAL over HTTP as bbt_live_app)"
  LIVE_PG_APP_URL="$APP_URL" LIVE_PG_SUPER_URL="$SUPER_URL" \
    npx vitest run -c vitest.config.e2e.ts test/live-pg/core-loop.e2e-spec.ts
  step "FR-8.4 quota suite (trigger buckets, Priority-0 floor, capacity lock, R2 accounting, HTTP 413 codes)"
  LIVE_PG_APP_URL="$APP_URL" LIVE_PG_SUPER_URL="$SUPER_URL" \
    npx vitest run -c vitest.config.e2e.ts test/live-pg/quotas.e2e-spec.ts
  step "dual-lane encrypted discussion suite (exact recipients per lane, stale version, plaintext and cross-tenant refusal)"
  LIVE_PG_APP_URL="$APP_URL" LIVE_PG_SUPER_URL="$SUPER_URL" \
    npx vitest run -c vitest.config.e2e.ts test/live-pg/discussions.e2e-spec.ts
  step "account suite (researcher registration, signed-in intake key, single-use password reset revoking sessions)"
  LIVE_PG_APP_URL="$APP_URL" LIVE_PG_SUPER_URL="$SUPER_URL" \
    npx vitest run -c vitest.config.e2e.ts test/live-pg/accounts.e2e-spec.ts
  step "team gap suite (invitations, recovery codes, sessions, consent, inbox, commits, programs, roles, certificate, live updates)"
  LIVE_PG_APP_URL="$APP_URL" LIVE_PG_SUPER_URL="$SUPER_URL" \
    npx vitest run -c vitest.config.e2e.ts test/live-pg/gap-team.e2e-spec.ts
  step "researcher gap suite (private programs, own-report actions, researcher and guest files, retest, public credit)"
  LIVE_PG_APP_URL="$APP_URL" LIVE_PG_SUPER_URL="$SUPER_URL" \
    npx vitest run -c vitest.config.e2e.ts test/live-pg/gap-researcher.e2e-spec.ts
fi

step "Audit #151 F1: verify non-superuser Neon future SECURITY DEFINER grant -> transfer -> revoke pattern"
NEON_PW="$(openssl rand -hex 16)"
"${PSQL[@]}" -c "CREATE ROLE bbt_neon_owner LOGIN PASSWORD '${NEON_PW}' NOSUPERUSER CREATEDB CREATEROLE NOBYPASSRLS;"
"${PSQL[@]}" -c "GRANT bbt_fn_owner TO bbt_neon_owner;"
"${PSQL[@]}" -c "CREATE DATABASE bbt_neon_future OWNER bbt_neon_owner;"
docker exec -i -e PGPASSWORD="$NEON_PW" "$NAME" psql -v ON_ERROR_STOP=1 -q -h 127.0.0.1 -U bbt_neon_owner -d bbt_neon_future <<'SQL'
CREATE SCHEMA bbt_core AUTHORIZATION bbt_neon_owner;
REVOKE CREATE ON SCHEMA bbt_core FROM PUBLIC, bbt_app_runtime, bbt_fn_owner;
GRANT USAGE ON SCHEMA bbt_core TO bbt_app_runtime, bbt_fn_owner;

CREATE OR REPLACE FUNCTION bbt_core.fn_future_probe() RETURNS INTEGER
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, bbt_core, pg_temp
AS 'SELECT 1';

-- 1. Without temporary GRANT CREATE, non-superuser ALTER FUNCTION ... OWNER TO bbt_fn_owner must fail (42501).
DO $$
BEGIN
  BEGIN
    ALTER FUNCTION bbt_core.fn_future_probe() OWNER TO bbt_fn_owner;
    RAISE EXCEPTION 'Expected 42501 when bbt_fn_owner lacks CREATE on bbt_core';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END
$$;

-- 2. With the documented grant -> transfer -> revoke bracket, ownership transfer succeeds and CREATE stays revoked.
GRANT CREATE ON SCHEMA bbt_core TO bbt_fn_owner;
ALTER FUNCTION bbt_core.fn_future_probe() OWNER TO bbt_fn_owner;
REVOKE CREATE ON SCHEMA bbt_core FROM bbt_fn_owner;

DO $$
DECLARE
  fn_owner TEXT;
BEGIN
  SELECT pg_get_userbyid(proowner) INTO fn_owner
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'bbt_core' AND p.proname = 'fn_future_probe';

  IF fn_owner <> 'bbt_fn_owner' THEN
    RAISE EXCEPTION 'Expected fn_future_probe owner bbt_fn_owner, got %', fn_owner;
  END IF;
  IF has_schema_privilege('bbt_fn_owner', 'bbt_core', 'CREATE') THEN
    RAISE EXCEPTION 'bbt_fn_owner must not retain CREATE on bbt_core after revoke';
  END IF;
END
$$;
SQL
echo "PASS: non-superuser future definer grant -> transfer -> revoke pattern verified"

step "ALL LIVE CHECKS PASSED"
