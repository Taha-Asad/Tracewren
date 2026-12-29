-- Hardened SECURITY DEFINER lookup for registered hunters to list ONLY their own submitted reports (FR-1.3 / FR-8.2c).
-- Cryptographic in-database identity proof: accepts the caller's RAW session token (never stored in the DB),
-- hashes it inside PostgreSQL via built-in pg_catalog.sha256(), and verifies BOTH:
--   1. transaction-local `app.current_user_id` is set, AND
--   2. `bbt_core.sessions` holds an active, non-expired row with `token_hash = sha256(p_raw_session_token)` and `user_id = app.current_user_id`.
-- Because `bbt_core.sessions` only stores SHA-256 hashes, even a compromised bbt_app_runtime caller that SELECTs
-- another user's `token_hash` from `bbt_core.sessions` cannot forge the preimage to read that user's reports.

GRANT SELECT ON bbt_core.reports, bbt_core.programs, bbt_core.sessions TO bbt_fn_owner;

DROP POLICY IF EXISTS rls_programs_hunter_self_definer ON bbt_core.programs;
DROP POLICY IF EXISTS rls_reports_hunter_self_definer ON bbt_core.reports;
CREATE POLICY rls_reports_hunter_self_definer ON bbt_core.reports
  FOR SELECT
  TO bbt_fn_owner
  USING (
    hunter_id IS NOT NULL
    AND hunter_id = NULLIF(pg_catalog.current_setting('app.definer_lookup_id', true), '')::uuid
  );

DROP FUNCTION IF EXISTS bbt_core.fn_list_hunter_reports(UUID);

CREATE OR REPLACE FUNCTION bbt_core.fn_list_hunter_reports(p_raw_session_token TEXT)
RETURNS TABLE (
  id UUID,
  display_id TEXT,
  organization_id UUID,
  program_id UUID,
  program_slug TEXT,
  program_name TEXT,
  state TEXT,
  state_version INTEGER,
  operational_label TEXT,
  cvss_score NUMERIC,
  title_ciphertext TEXT,
  encrypted_payload TEXT,
  created_at TIMESTAMPTZ(3),
  updated_at TIMESTAMPTZ(3)
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, bbt_core, pg_temp
AS $$
DECLARE
  v_caller_id UUID := NULLIF(pg_catalog.current_setting('app.current_user_id', true), '')::uuid;
  v_clean_token TEXT := trim(COALESCE(p_raw_session_token, ''));
  v_computed_hash TEXT;
  v_session_valid BOOLEAN := false;
  v_rep RECORD;
  v_prog RECORD;
BEGIN
  -- Mandatory first-line GUC reset (SRS FR-8.2c)
  PERFORM pg_catalog.set_config('app.definer_lookup_id', '', true),
          pg_catalog.set_config('app.definer_org_id', '', true),
          pg_catalog.set_config('app.definer_cron_mode', 'OFF', true),
          pg_catalog.set_config('app.definer_public_slug', '', true),
          pg_catalog.set_config('app.definer_public_directory', 'OFF', true),
          pg_catalog.set_config('app.quota_exempt_reason', '', true);

  IF v_caller_id IS NULL OR v_clean_token = '' THEN
    RETURN;
  END IF;

  -- Preimage proof: hash the raw session token inside PostgreSQL so stolen DB token_hash values cannot pass
  v_computed_hash := pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(v_clean_token, 'UTF8')), 'hex');

  SELECT EXISTS (
    SELECT 1
    FROM bbt_core.sessions s
    WHERE s.token_hash = v_computed_hash
      AND s.user_id = v_caller_id
      AND s.expires_at > NOW()
  ) INTO v_session_valid;

  IF NOT COALESCE(v_session_valid, false) THEN
    RETURN;
  END IF;

  PERFORM pg_catalog.set_config('app.definer_lookup_id', v_caller_id::text, true);

  FOR v_rep IN
    SELECT
      r.id,
      r.display_id,
      r.organization_id,
      r.program_id,
      r.state::text AS state,
      r.state_version,
      r.operational_label,
      r.cvss_score,
      r.title_ciphertext,
      r.encrypted_payload,
      r.created_at,
      r.updated_at
    FROM bbt_core.reports r
    WHERE r.hunter_id = v_caller_id
    ORDER BY r.created_at DESC
    LIMIT 200
  LOOP
    PERFORM pg_catalog.set_config('app.definer_org_id', v_rep.organization_id::text, true);
    SELECT p.slug, p.name
      INTO v_prog
    FROM bbt_core.programs p
    WHERE p.id = v_rep.program_id
      AND p.organization_id = v_rep.organization_id
    LIMIT 1;

    id := v_rep.id;
    display_id := v_rep.display_id;
    organization_id := v_rep.organization_id;
    program_id := v_rep.program_id;
    program_slug := COALESCE(v_prog.slug, '');
    program_name := COALESCE(v_prog.name, '');
    state := v_rep.state;
    state_version := v_rep.state_version;
    operational_label := v_rep.operational_label;
    cvss_score := v_rep.cvss_score;
    title_ciphertext := v_rep.title_ciphertext;
    encrypted_payload := v_rep.encrypted_payload;
    created_at := v_rep.created_at;
    updated_at := v_rep.updated_at;
    RETURN NEXT;
  END LOOP;
END;
$$;

ALTER FUNCTION bbt_core.fn_list_hunter_reports(TEXT) OWNER TO bbt_fn_owner;
REVOKE ALL ON FUNCTION bbt_core.fn_list_hunter_reports(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION bbt_core.fn_list_hunter_reports(TEXT) TO bbt_app_runtime;
