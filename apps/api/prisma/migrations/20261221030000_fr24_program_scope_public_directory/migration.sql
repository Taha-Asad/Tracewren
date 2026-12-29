-- FR-2.4: structured IN_SCOPE / OUT_OF_SCOPE asset tables on each program (expand-only, idempotent).
-- FR-1.5a / SCR-01: public program discovery through a read-only SECURITY DEFINER directory function.
-- The runtime role has no tenant context on public pages, so a plain query under FORCE RLS returns
-- zero rows; the definer exposes only public-safe columns of PUBLIC programs of onboarded organizations.

ALTER TABLE bbt_core.programs ADD COLUMN IF NOT EXISTS in_scope_assets TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE bbt_core.programs ADD COLUMN IF NOT EXISTS out_of_scope_assets TEXT[] NOT NULL DEFAULT '{}';

DROP POLICY IF EXISTS rls_programs_public_directory_definer ON bbt_core.programs;
CREATE POLICY rls_programs_public_directory_definer ON bbt_core.programs
  FOR SELECT
  TO bbt_fn_owner
  USING (
    visibility = 'PUBLIC'
    AND pg_catalog.current_setting('app.definer_public_directory', true) = 'ON'
  );

CREATE OR REPLACE FUNCTION bbt_core.fn_public_program_directory(p_slug TEXT DEFAULT NULL)
RETURNS TABLE (
  program_id UUID,
  organization_id UUID,
  name TEXT,
  slug TEXT,
  policy_markdown TEXT,
  in_scope_assets TEXT[],
  out_of_scope_assets TEXT[],
  created_at TIMESTAMPTZ,
  org_name TEXT,
  org_slug TEXT,
  org_domain TEXT,
  org_domain_verified BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, bbt_core, pg_temp
AS $$
DECLARE
  v_clean_slug TEXT := lower(trim(COALESCE(p_slug, '')));
  v_prog RECORD;
  v_org RECORD;
BEGIN
  -- Mandatory first-line GUC reset (SRS FR-8.2c)
  PERFORM pg_catalog.set_config('app.definer_lookup_id', '', true),
          pg_catalog.set_config('app.definer_org_id', '', true),
          pg_catalog.set_config('app.definer_cron_mode', 'OFF', true),
          pg_catalog.set_config('app.definer_public_slug', '', true),
          pg_catalog.set_config('app.quota_exempt_reason', '', true),
          pg_catalog.set_config('app.definer_public_directory', 'ON', true);

  FOR v_prog IN
    SELECT p.id, p.organization_id, p.name, p.slug, p.policy_markdown,
           p.in_scope_assets, p.out_of_scope_assets, p.created_at
      FROM bbt_core.programs p
     WHERE p.visibility = 'PUBLIC'
       AND (v_clean_slug = '' OR p.slug = v_clean_slug)
     ORDER BY p.created_at DESC
     LIMIT 200
  LOOP
    -- One organization at a time through the existing narrow definer_org_id policy.
    PERFORM pg_catalog.set_config('app.definer_org_id', v_prog.organization_id::text, true);
    SELECT o.name, o.slug, o.domain, o.domain_verified, o.onboarding_completed_at
      INTO v_org
      FROM bbt_core.organizations o
     WHERE o.id = v_prog.organization_id
     LIMIT 1;
    IF FOUND AND v_org.onboarding_completed_at IS NOT NULL THEN
      program_id := v_prog.id;
      organization_id := v_prog.organization_id;
      name := v_prog.name;
      slug := v_prog.slug;
      policy_markdown := v_prog.policy_markdown;
      in_scope_assets := v_prog.in_scope_assets;
      out_of_scope_assets := v_prog.out_of_scope_assets;
      created_at := v_prog.created_at;
      org_name := v_org.name;
      org_slug := v_org.slug;
      org_domain := v_org.domain;
      org_domain_verified := v_org.domain_verified;
      RETURN NEXT;
    END IF;
  END LOOP;

  PERFORM pg_catalog.set_config('app.definer_org_id', '', true),
          pg_catalog.set_config('app.definer_public_directory', 'OFF', true);
END;
$$;

ALTER FUNCTION bbt_core.fn_public_program_directory(TEXT) OWNER TO bbt_fn_owner;
REVOKE ALL ON FUNCTION bbt_core.fn_public_program_directory(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION bbt_core.fn_public_program_directory(TEXT) TO bbt_app_runtime;
