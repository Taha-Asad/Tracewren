-- Live RLS checks, run by test/live-pg/run-live-pg.sh against a disposable database.
-- Connects as a LOGIN role that is a member of bbt_app_runtime (NOSUPERUSER, NOBYPASSRLS).
-- Every check RAISEs on failure, so psql -v ON_ERROR_STOP=1 exits non-zero.
\set ON_ERROR_STOP 1
SET ROLE bbt_app_runtime;

DO $chk$
DECLARE
  t TEXT;
  n BIGINT;
  missing TEXT := '';
  tenant_tables TEXT[] := ARRAY[
    'organizations','programs','program_defenders','program_invitations','submission_sessions',
    'upload_reservations','reports','report_recipients','cvss_assessment_history','discussion_messages',
    'remediation_records','retest_evidence','attachments','guest_mutation_nonces',
    'organization_audit_heads','audit_events','notification_outbox','organization_github_configs',
    'user_memberships'];
BEGIN
  IF (SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname = current_user) THEN
    RAISE EXCEPTION 'FAIL: checks must run as a non-superuser, non-BYPASSRLS role (got %)', current_user;
  END IF;

  -- 1. ENABLE + FORCE RLS on every tenant table (FR-8.2b) plus user_memberships (Taha 2026-12-20).
  FOREACH t IN ARRAY tenant_tables LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace s ON s.oid = c.relnamespace
                   WHERE s.nspname = 'bbt_core' AND c.relname = t AND c.relrowsecurity AND c.relforcerowsecurity) THEN
      missing := missing || ' ' || t;
    END IF;
  END LOOP;
  IF missing <> '' THEN RAISE EXCEPTION 'FAIL: tables without ENABLE+FORCE RLS:%', missing; END IF;
  RAISE NOTICE 'PASS 1: ENABLE+FORCE RLS on % tables', array_length(tenant_tables, 1);

  -- 2. No tenant context => zero visible rows on every tenant table.
  PERFORM set_config('app.current_tenant_id', '', true);
  FOREACH t IN ARRAY tenant_tables LOOP
    EXECUTE format('SELECT count(*) FROM bbt_core.%I', t) INTO n;
    IF n <> 0 THEN RAISE EXCEPTION 'FAIL: % rows visible in % without tenant context', n, t; END IF;
  END LOOP;
  RAISE NOTICE 'PASS 2: zero rows visible without tenant context';
END
$chk$;

-- 3. Tenant A context sees only tenant A rows (fixture rows inserted by the runner as superuser).
DO $chk$
DECLARE n_a BIGINT; n_b BIGINT; n_child BIGINT; n_mem BIGINT;
BEGIN
  PERFORM set_config('app.current_tenant_id', '00000000-0000-4000-8000-00000000000a', true);
  SELECT count(*) INTO n_a FROM bbt_core.reports WHERE organization_id = '00000000-0000-4000-8000-00000000000a';
  SELECT count(*) INTO n_b FROM bbt_core.reports WHERE organization_id = '00000000-0000-4000-8000-00000000000b';
  SELECT count(*) INTO n_child FROM bbt_core.discussion_messages;
  SELECT count(*) INTO n_mem FROM bbt_core.user_memberships;
  IF n_a <> 1 OR n_b <> 0 THEN RAISE EXCEPTION 'FAIL: tenant A sees A=% B=% reports (want 1/0)', n_a, n_b; END IF;
  IF n_child <> 1 THEN RAISE EXCEPTION 'FAIL: tenant A sees % discussion_messages (want 1: only its own)', n_child; END IF;
  IF n_mem <> 1 THEN RAISE EXCEPTION 'FAIL: tenant A sees % user_memberships (want 1)', n_mem; END IF;
  RAISE NOTICE 'PASS 3: tenant A sees only its own reports, child rows and memberships';
END
$chk$;

-- 4. Cross-tenant INSERT is rejected by WITH CHECK (42501).
DO $chk$
BEGIN
  PERFORM set_config('app.current_tenant_id', '00000000-0000-4000-8000-00000000000a', true);
  BEGIN
    INSERT INTO bbt_core.discussion_messages (id, report_id, sender_actor_type, lane, encrypted_body, body_sha256)
    VALUES (gen_random_uuid(), '00000000-0000-4000-8000-0000000000b1', 'DEFENDER', 'RESEARCHER_ORG', 'x', repeat('0', 64));
    RAISE EXCEPTION 'FAIL: cross-tenant discussion_messages insert succeeded';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS 4: cross-tenant child insert rejected (42501)';
  END;
END
$chk$;

-- 5. Membership lookup for the signed-in user works without tenant context (user policy).
DO $chk$
DECLARE n BIGINT;
BEGIN
  PERFORM set_config('app.current_tenant_id', '', true);
  PERFORM set_config('app.current_user_id', '00000000-0000-4000-8000-0000000000a9', true);
  SELECT count(*) INTO n FROM bbt_core.user_memberships;
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL: user context sees % memberships (want 1: own only)', n; END IF;
  PERFORM set_config('app.current_user_id', '', true);
  RAISE NOTICE 'PASS 5: user-scoped membership lookup sees only own membership';
END
$chk$;

-- 6. audit_events is append-only for the runtime role.
DO $chk$
BEGIN
  PERFORM set_config('app.current_tenant_id', '00000000-0000-4000-8000-00000000000a', true);
  BEGIN
    UPDATE bbt_core.audit_events SET action = 'tampered';
    RAISE EXCEPTION 'FAIL: runtime role could UPDATE audit_events';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS 6: audit_events UPDATE denied (42501)';
  END;
  BEGIN
    DELETE FROM bbt_core.audit_events;
    RAISE EXCEPTION 'FAIL: runtime role could DELETE audit_events';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS 7: audit_events DELETE denied (42501)';
  END;
END
$chk$;


-- 8. Public directory least privilege (audit #140 N2): the runtime role may call only
--    fn_public_program_directory; the unused count-returning definers are not executable.
DO $chk$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM bbt_core.fn_public_program_directory(NULL);
  RAISE NOTICE 'PASS 8a: runtime role can execute fn_public_program_directory (% rows)', n;
  BEGIN
    PERFORM * FROM bbt_core.fn_list_public_programs();
    RAISE EXCEPTION 'FAIL: runtime role could execute fn_list_public_programs';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS 8b: fn_list_public_programs EXECUTE denied (42501)';
  END;
  BEGIN
    PERFORM * FROM bbt_core.fn_get_public_program_by_slug('runtime-a');
    RAISE EXCEPTION 'FAIL: runtime role could execute fn_get_public_program_by_slug';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS 8c: fn_get_public_program_by_slug EXECUTE denied (42501)';
  END;
END
$chk$;

-- 9. FR-1.1 (DEC-052): no link into another organization. Row-level security alone lets these through.
DO $chk$
DECLARE bad TEXT;
BEGIN
  PERFORM set_config('app.current_tenant_id', '00000000-0000-4000-8000-00000000000a', true);
  BEGIN
    UPDATE bbt_core.reports SET program_id = '00000000-0000-4000-8000-0000000000b2' WHERE id = '00000000-0000-4000-8000-0000000000a1';
    RAISE EXCEPTION 'FAIL: a report was linked to a program of another organization';
  EXCEPTION WHEN foreign_key_violation THEN
    RAISE NOTICE 'PASS 9a: program of another organization refused (23503)';
  END;
  BEGIN
    UPDATE bbt_core.reports SET duplicate_of_report_id = '00000000-0000-4000-8000-0000000000b1' WHERE id = '00000000-0000-4000-8000-0000000000a1';
    RAISE EXCEPTION 'FAIL: a report was marked as a duplicate of a report of another organization';
  EXCEPTION WHEN foreign_key_violation THEN
    RAISE NOTICE 'PASS 9b: duplicate of a report of another organization refused (23503)';
  END;

  -- Holds for tables added later too: when both sides have organization_id, the key must include it.
  SELECT string_agg(c.conname, ', ') INTO bad FROM pg_constraint c
   WHERE c.contype = 'f' AND c.connamespace = 'bbt_core'::regnamespace AND array_length(c.conkey, 1) = 1
     AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.conrelid AND a.attname = 'organization_id' AND NOT a.attisdropped)
     AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.confrelid AND a.attname = 'organization_id' AND NOT a.attisdropped);
  IF bad IS NOT NULL THEN RAISE EXCEPTION 'FAIL: links that ignore the organization: %', bad; END IF;
  RAISE NOTICE 'PASS 9c: every link between tenant tables includes the organization';

  -- Prisma writes a plain SET NULL, which would also empty organization_id and make the delete fail.
  SELECT string_agg(c.conname, ', ') INTO bad FROM pg_constraint c
   WHERE c.contype = 'f' AND c.connamespace = 'bbt_core'::regnamespace AND c.confdeltype = 'n' AND array_length(c.conkey, 1) > 1
     AND (c.confdelsetcols IS NULL OR array_length(c.confdelsetcols, 1) <> 1);
  IF bad IS NOT NULL THEN RAISE EXCEPTION 'FAIL: SET NULL without its column: %', bad; END IF;
  RAISE NOTICE 'PASS 9d: SET NULL empties only the link';
END
$chk$;

RESET ROLE;
