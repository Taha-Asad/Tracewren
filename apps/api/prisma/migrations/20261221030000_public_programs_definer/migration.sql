-- Hardened SECURITY DEFINER lookup for unauthenticated public program directory (BYP-018 / FR-8.2c).
-- Allows bbt_app_runtime to list and look up PUBLIC programs without bypassing FORCE RLS on private programs or tenant tables.

GRANT SELECT ON bbt_core.programs, bbt_core.organizations, bbt_core.reports, bbt_core.program_defenders TO bbt_fn_owner;

DROP POLICY IF EXISTS rls_programs_public_directory_definer ON bbt_core.programs;
CREATE POLICY rls_programs_public_directory_definer ON bbt_core.programs
  FOR SELECT
  TO bbt_fn_owner
  USING (
    visibility = 'PUBLIC'
    AND pg_catalog.current_setting('app.definer_public_directory', true) = 'ON'
  );

DROP POLICY IF EXISTS rls_organizations_public_directory_definer ON bbt_core.organizations;
CREATE POLICY rls_organizations_public_directory_definer ON bbt_core.organizations
  FOR SELECT
  TO bbt_fn_owner
  USING (
    pg_catalog.current_setting('app.definer_public_directory', true) = 'ON'
    AND EXISTS (
      SELECT 1
      FROM bbt_core.programs p
      WHERE p.organization_id = bbt_core.organizations.id
        AND p.visibility = 'PUBLIC'
    )
  );

DROP POLICY IF EXISTS rls_reports_public_directory_definer ON bbt_core.reports;
CREATE POLICY rls_reports_public_directory_definer ON bbt_core.reports
  FOR SELECT
  TO bbt_fn_owner
  USING (
    pg_catalog.current_setting('app.definer_public_directory', true) = 'ON'
    AND EXISTS (
      SELECT 1
      FROM bbt_core.programs p
      WHERE p.id = bbt_core.reports.program_id
        AND p.visibility = 'PUBLIC'
    )
  );

DROP POLICY IF EXISTS rls_program_defenders_public_directory_definer ON bbt_core.program_defenders;
CREATE POLICY rls_program_defenders_public_directory_definer ON bbt_core.program_defenders
  FOR SELECT
  TO bbt_fn_owner
  USING (
    pg_catalog.current_setting('app.definer_public_directory', true) = 'ON'
    AND EXISTS (
      SELECT 1
      FROM bbt_core.programs p
      WHERE p.id = bbt_core.program_defenders.program_id
        AND p.visibility = 'PUBLIC'
    )
  );

CREATE OR REPLACE FUNCTION bbt_core.fn_list_public_programs()
RETURNS TABLE (
  id UUID,
  organization_id UUID,
  name TEXT,
  slug TEXT,
  visibility TEXT,
  policy_markdown TEXT,
  created_at TIMESTAMPTZ(3),
  org_id UUID,
  org_name TEXT,
  org_slug TEXT,
  org_domain TEXT,
  org_domain_verified BOOLEAN,
  active_reports_count BIGINT,
  defenders_count BIGINT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, bbt_core, pg_temp
AS $$
BEGIN
  -- Mandatory first-line GUC reset (SRS FR-8.2c)
  PERFORM pg_catalog.set_config('app.definer_lookup_id', '', true),
          pg_catalog.set_config('app.definer_org_id', '', true),
          pg_catalog.set_config('app.definer_cron_mode', 'OFF', true),
          pg_catalog.set_config('app.definer_public_slug', '', true),
          pg_catalog.set_config('app.definer_public_directory', 'ON', true),
          pg_catalog.set_config('app.quota_exempt_reason', '', true);

  RETURN QUERY
  SELECT
    p.id,
    p.organization_id,
    p.name,
    p.slug,
    p.visibility::text,
    p.policy_markdown,
    p.created_at,
    o.id AS org_id,
    o.name AS org_name,
    o.slug AS org_slug,
    o.domain AS org_domain,
    o.domain_verified AS org_domain_verified,
    (SELECT COUNT(*) FROM bbt_core.reports r WHERE r.program_id = p.id)::bigint AS active_reports_count,
    (SELECT COUNT(*) FROM bbt_core.program_defenders d WHERE d.program_id = p.id)::bigint AS defenders_count
  FROM bbt_core.programs p
  INNER JOIN bbt_core.organizations o ON o.id = p.organization_id
  WHERE p.visibility = 'PUBLIC'
  ORDER BY p.created_at DESC;
END;
$$;

ALTER FUNCTION bbt_core.fn_list_public_programs() OWNER TO bbt_fn_owner;
REVOKE ALL ON FUNCTION bbt_core.fn_list_public_programs() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION bbt_core.fn_list_public_programs() TO bbt_app_runtime;

CREATE OR REPLACE FUNCTION bbt_core.fn_get_public_program_by_slug(p_slug TEXT)
RETURNS TABLE (
  id UUID,
  organization_id UUID,
  name TEXT,
  slug TEXT,
  visibility TEXT,
  policy_markdown TEXT,
  created_at TIMESTAMPTZ(3),
  org_id UUID,
  org_name TEXT,
  org_slug TEXT,
  org_domain TEXT,
  org_domain_verified BOOLEAN,
  active_reports_count BIGINT,
  defenders_count BIGINT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, bbt_core, pg_temp
AS $$
DECLARE
  v_clean_slug TEXT := lower(trim(COALESCE(p_slug, '')));
BEGIN
  -- Mandatory first-line GUC reset (SRS FR-8.2c)
  PERFORM pg_catalog.set_config('app.definer_lookup_id', '', true),
          pg_catalog.set_config('app.definer_org_id', '', true),
          pg_catalog.set_config('app.definer_cron_mode', 'OFF', true),
          pg_catalog.set_config('app.definer_public_slug', '', true),
          pg_catalog.set_config('app.definer_public_directory', 'ON', true),
          pg_catalog.set_config('app.quota_exempt_reason', '', true);

  IF v_clean_slug = '' THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    p.id,
    p.organization_id,
    p.name,
    p.slug,
    p.visibility::text,
    p.policy_markdown,
    p.created_at,
    o.id AS org_id,
    o.name AS org_name,
    o.slug AS org_slug,
    o.domain AS org_domain,
    o.domain_verified AS org_domain_verified,
    (SELECT COUNT(*) FROM bbt_core.reports r WHERE r.program_id = p.id)::bigint AS active_reports_count,
    (SELECT COUNT(*) FROM bbt_core.program_defenders d WHERE d.program_id = p.id)::bigint AS defenders_count
  FROM bbt_core.programs p
  INNER JOIN bbt_core.organizations o ON o.id = p.organization_id
  WHERE p.visibility = 'PUBLIC'
    AND p.slug = v_clean_slug
  LIMIT 1;
END;
$$;

ALTER FUNCTION bbt_core.fn_get_public_program_by_slug(TEXT) OWNER TO bbt_fn_owner;
REVOKE ALL ON FUNCTION bbt_core.fn_get_public_program_by_slug(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION bbt_core.fn_get_public_program_by_slug(TEXT) TO bbt_app_runtime;
