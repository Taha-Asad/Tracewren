-- Phase B Migration 2: Restricted Runtime Roles (FR-8.2a), FORCE ROW LEVEL SECURITY (FR-8.2b),
-- and Append-Only Audit Ledger Privilege & Trigger Enforcement (FR-8.5a).
-- Strictly idempotent and non-destructive.

-- 1. Restricted non-superuser roles (FR-8.2a)
-- Create if absent, then reset role attributes so pre-existing roles cannot retain privileges.
-- Managed PostgreSQL providers (e.g. Neon) run migrations as a CREATEROLE owner rather than SUPERUSER;
-- PostgreSQL rejects ALTER/CREATE ROLE ... NOSUPERUSER/NOBYPASSRLS for non-superusers (42501), so we
-- apply those attributes directly when is_superuser='on' and assert fail-closed otherwise.
DO $$
DECLARE
  is_super BOOLEAN := pg_catalog.current_setting('is_superuser') = 'on';
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'bbt_app_runtime') THEN
    IF is_super THEN
      CREATE ROLE bbt_app_runtime NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
    ELSE
      CREATE ROLE bbt_app_runtime NOLOGIN NOCREATEDB NOCREATEROLE;
    END IF;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'bbt_fn_owner') THEN
    IF is_super THEN
      CREATE ROLE bbt_fn_owner NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
    ELSE
      CREATE ROLE bbt_fn_owner NOLOGIN NOCREATEDB NOCREATEROLE;
    END IF;
  END IF;

  IF is_super THEN
    ALTER ROLE bbt_app_runtime NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
    ALTER ROLE bbt_fn_owner NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  ELSE
    ALTER ROLE bbt_app_runtime NOLOGIN NOCREATEDB NOCREATEROLE;
    ALTER ROLE bbt_fn_owner NOLOGIN NOCREATEDB NOCREATEROLE;
    -- Allow the non-superuser migration owner to transfer SECURITY DEFINER function ownership to bbt_fn_owner.
    -- CREATE on bbt_core for bbt_fn_owner is required by PostgreSQL for non-superuser ALTER FUNCTION ... OWNER TO
    -- and is revoked unconditionally in final migration 20261221100000_finalize_schema_create_revoke.
    EXECUTE format('GRANT bbt_fn_owner TO %I', CURRENT_USER);
    GRANT CREATE ON SCHEMA bbt_core TO bbt_fn_owner;
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_roles
    WHERE rolname IN ('bbt_app_runtime', 'bbt_fn_owner')
      AND (rolsuper OR rolbypassrls OR rolcanlogin OR rolcreatedb OR rolcreaterole)
  ) THEN
    RAISE EXCEPTION 'Restricted roles bbt_app_runtime/bbt_fn_owner must not hold privileged attributes (FR-8.2a)';
  END IF;
END
$$;

REVOKE CREATE ON SCHEMA public FROM PUBLIC, bbt_app_runtime, bbt_fn_owner;
REVOKE CREATE ON SCHEMA bbt_core FROM PUBLIC, bbt_app_runtime;
DO $$
BEGIN
  IF pg_catalog.current_setting('is_superuser') = 'on' THEN
    REVOKE CREATE ON SCHEMA bbt_core FROM bbt_fn_owner;
  END IF;
END
$$;
GRANT USAGE ON SCHEMA bbt_core TO bbt_app_runtime, bbt_fn_owner;

-- Singleton non-tenant cluster quota table
GRANT SELECT, UPDATE ON bbt_core.cluster_storage_state TO bbt_app_runtime, bbt_fn_owner;

-- Operational application & tenant tables: grant standard DML to bbt_app_runtime (RLS enforces tenant isolation);
-- audit_events is explicitly restricted to SELECT, INSERT only in section 3 below.
GRANT SELECT, INSERT, UPDATE, DELETE ON
  bbt_core.users,
  bbt_core.sessions,
  bbt_core.user_memberships,
  bbt_core.user_keys,
  bbt_core.auth_login_attempt_buckets,
  bbt_core.organizations,
  bbt_core.programs,
  bbt_core.program_defenders,
  bbt_core.program_invitations,
  bbt_core.submission_sessions,
  bbt_core.upload_reservations,
  bbt_core.reports,
  bbt_core.report_recipients,
  bbt_core.attachments,
  bbt_core.cvss_assessment_history,
  bbt_core.discussion_messages,
  bbt_core.remediation_records,
  bbt_core.retest_evidence,
  bbt_core.guest_mutation_nonces,
  bbt_core.notification_outbox,
  bbt_core.organization_github_configs
TO bbt_app_runtime;

-- 2. ENABLE + FORCE ROW LEVEL SECURITY across organizations and all tenant-scoped tables (FR-8.2b)
ALTER TABLE bbt_core.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE bbt_core.organizations FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rls_organizations_runtime ON bbt_core.organizations;
CREATE POLICY rls_organizations_runtime ON bbt_core.organizations
  TO bbt_app_runtime
  USING (id = NULLIF(pg_catalog.current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (id = NULLIF(pg_catalog.current_setting('app.current_tenant_id', true), '')::uuid);

DROP POLICY IF EXISTS rls_organizations_definer ON bbt_core.organizations;
CREATE POLICY rls_organizations_definer ON bbt_core.organizations
  TO bbt_fn_owner
  USING (id = NULLIF(pg_catalog.current_setting('app.definer_org_id', true), '')::uuid)
  WITH CHECK (id = NULLIF(pg_catalog.current_setting('app.definer_org_id', true), '')::uuid);

DO $$
DECLARE
  tbl TEXT;
  tenant_tables TEXT[] := ARRAY[
    'programs',
    'program_defenders',
    'program_invitations',
    'submission_sessions',
    'upload_reservations',
    'reports',
    'organization_audit_heads',
    'audit_events',
    'notification_outbox',
    'organization_github_configs'
  ];
BEGIN
  FOREACH tbl IN ARRAY tenant_tables LOOP
    EXECUTE format('ALTER TABLE bbt_core.%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('ALTER TABLE bbt_core.%I FORCE ROW LEVEL SECURITY', tbl);

    EXECUTE format('DROP POLICY IF EXISTS rls_%s_runtime ON bbt_core.%I', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY rls_%s_runtime ON bbt_core.%I TO bbt_app_runtime
       USING (organization_id = NULLIF(pg_catalog.current_setting(''app.current_tenant_id'', true), '''')::uuid)
       WITH CHECK (organization_id = NULLIF(pg_catalog.current_setting(''app.current_tenant_id'', true), '''')::uuid)',
      tbl, tbl
    );

    EXECUTE format('DROP POLICY IF EXISTS rls_%s_definer ON bbt_core.%I', tbl, tbl);
    IF tbl IN ('reports', 'programs') THEN
      EXECUTE format(
        'CREATE POLICY rls_%s_definer ON bbt_core.%I TO bbt_fn_owner
         USING (
           organization_id = NULLIF(pg_catalog.current_setting(''app.definer_org_id'', true), '''')::uuid
           OR id = NULLIF(pg_catalog.current_setting(''app.definer_lookup_id'', true), '''')::uuid
           OR pg_catalog.current_setting(''app.definer_cron_mode'', true) = ''ON''
         )
         WITH CHECK (
           organization_id = NULLIF(pg_catalog.current_setting(''app.definer_org_id'', true), '''')::uuid
         )',
        tbl, tbl
      );
    ELSE
      EXECUTE format(
        'CREATE POLICY rls_%s_definer ON bbt_core.%I TO bbt_fn_owner
         USING (organization_id = NULLIF(pg_catalog.current_setting(''app.definer_org_id'', true), '''')::uuid)
         WITH CHECK (organization_id = NULLIF(pg_catalog.current_setting(''app.definer_org_id'', true), '''')::uuid)',
        tbl, tbl
      );
    END IF;
  END LOOP;

  -- Report-owned child tables (scoped via parent bbt_core.reports.organization_id, FR-8.2b)
  FOREACH tbl IN ARRAY ARRAY[
    'report_recipients',
    'attachments',
    'cvss_assessment_history',
    'discussion_messages',
    'remediation_records',
    'retest_evidence',
    'guest_mutation_nonces'
  ] LOOP
    EXECUTE format('ALTER TABLE bbt_core.%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('ALTER TABLE bbt_core.%I FORCE ROW LEVEL SECURITY', tbl);

    EXECUTE format('DROP POLICY IF EXISTS rls_%s_runtime ON bbt_core.%I', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY rls_%s_runtime ON bbt_core.%I TO bbt_app_runtime
       USING (EXISTS (
         SELECT 1 FROM bbt_core.reports r
         WHERE r.id = %I.report_id
           AND r.organization_id = NULLIF(pg_catalog.current_setting(''app.current_tenant_id'', true), '''')::uuid
       ))
       WITH CHECK (EXISTS (
         SELECT 1 FROM bbt_core.reports r
         WHERE r.id = %I.report_id
           AND r.organization_id = NULLIF(pg_catalog.current_setting(''app.current_tenant_id'', true), '''')::uuid
       ))',
      tbl, tbl, tbl, tbl
    );

    EXECUTE format('DROP POLICY IF EXISTS rls_%s_definer ON bbt_core.%I', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY rls_%s_definer ON bbt_core.%I TO bbt_fn_owner
       USING (EXISTS (
         SELECT 1 FROM bbt_core.reports r
         WHERE r.id = %I.report_id
           AND (
             r.organization_id = NULLIF(pg_catalog.current_setting(''app.definer_org_id'', true), '''')::uuid
             OR pg_catalog.current_setting(''app.definer_cron_mode'', true) = ''ON''
           )
       ))
       WITH CHECK (EXISTS (
         SELECT 1 FROM bbt_core.reports r
         WHERE r.id = %I.report_id
           AND r.organization_id = NULLIF(pg_catalog.current_setting(''app.definer_org_id'', true), '''')::uuid
       ))',
      tbl, tbl, tbl, tbl
    );
  END LOOP;
END
$$;

-- 3. Append-Only Audit Ledger Enforcement (FR-8.5a)
REVOKE UPDATE, DELETE, TRUNCATE ON bbt_core.audit_events FROM PUBLIC, bbt_app_runtime, bbt_fn_owner;
GRANT SELECT, INSERT ON bbt_core.audit_events TO bbt_app_runtime, bbt_fn_owner;
GRANT SELECT, INSERT, UPDATE ON bbt_core.organization_audit_heads TO bbt_app_runtime, bbt_fn_owner;

CREATE OR REPLACE FUNCTION bbt_core.fn_prevent_audit_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, bbt_core, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'AUDIT_EVENTS_IMMUTABLE: bbt_core.audit_events is strictly append-only.'
    USING ERRCODE = '42501';
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_events_append_only ON bbt_core.audit_events;
CREATE TRIGGER trg_audit_events_append_only
  BEFORE UPDATE OR DELETE ON bbt_core.audit_events
  FOR EACH ROW
  EXECUTE FUNCTION bbt_core.fn_prevent_audit_mutation();
