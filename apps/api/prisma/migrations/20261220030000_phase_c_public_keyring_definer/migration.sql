-- Phase C Migration: Hardened SECURITY DEFINER lookup for public program PGP keyring (FR-2.3 / FR-8.2c).
-- Uses a dedicated single-slug GUC (`app.definer_public_slug`) and narrow SELECT policy — NEVER sets `app.definer_cron_mode`.

-- Narrow least-privilege SELECT grant for SECURITY DEFINER owner (subject to FORCE RLS policies)
GRANT SELECT ON bbt_core.programs, bbt_core.organizations TO bbt_fn_owner;

DROP POLICY IF EXISTS rls_programs_public_keyring_definer ON bbt_core.programs;
CREATE POLICY rls_programs_public_keyring_definer ON bbt_core.programs
  FOR SELECT
  TO bbt_fn_owner
  USING (
    visibility = 'PUBLIC'
    AND slug = NULLIF(pg_catalog.current_setting('app.definer_public_slug', true), '')
  );

CREATE OR REPLACE FUNCTION bbt_core.fn_public_program_keyring_lookup(p_slug TEXT)
RETURNS TABLE (
  program_id UUID,
  organization_id UUID,
  slug TEXT,
  recipient_set_version INTEGER,
  recovery_public_key TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, bbt_core, pg_temp
AS $$
DECLARE
  v_clean_slug TEXT := lower(trim(COALESCE(p_slug, '')));
  v_prog RECORD;
  v_org_activated BOOLEAN := false;
BEGIN
  -- Mandatory first-line GUC reset (SRS FR-8.2c)
  PERFORM pg_catalog.set_config('app.definer_lookup_id', '', true),
          pg_catalog.set_config('app.definer_org_id', '', true),
          pg_catalog.set_config('app.definer_cron_mode', 'OFF', true),
          pg_catalog.set_config('app.definer_public_slug', '', true),
          pg_catalog.set_config('app.quota_exempt_reason', '', true);

  IF v_clean_slug = '' THEN
    RETURN;
  END IF;

  -- Narrow single-slug point lookup under rls_programs_public_keyring_definer
  PERFORM pg_catalog.set_config('app.definer_public_slug', v_clean_slug, true);

  SELECT p.id, p.organization_id, p.slug, p.recipient_set_version, p.recovery_public_key
    INTO v_prog
  FROM bbt_core.programs p
  WHERE p.slug = v_clean_slug
    AND p.visibility = 'PUBLIC'
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  -- Verify target organization has completed onboarding using narrow single-org GUC
  PERFORM pg_catalog.set_config('app.definer_org_id', v_prog.organization_id::text, true);

  SELECT (o.onboarding_completed_at IS NOT NULL)
    INTO v_org_activated
  FROM bbt_core.organizations o
  WHERE o.id = v_prog.organization_id
  LIMIT 1;

  IF NOT COALESCE(v_org_activated, false) THEN
    RETURN;
  END IF;

  program_id := v_prog.id;
  organization_id := v_prog.organization_id;
  slug := v_prog.slug;
  recipient_set_version := v_prog.recipient_set_version;
  recovery_public_key := v_prog.recovery_public_key;
  RETURN NEXT;
END;
$$;

ALTER FUNCTION bbt_core.fn_public_program_keyring_lookup(TEXT) OWNER TO bbt_fn_owner;
REVOKE ALL ON FUNCTION bbt_core.fn_public_program_keyring_lookup(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION bbt_core.fn_public_program_keyring_lookup(TEXT) TO bbt_app_runtime;
