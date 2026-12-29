-- Phase E Migration: Align guest_mutation_nonces with SRS FR-1.6f (128-bit hex nonce,
-- encrypted idempotent response cache, 5-minute TTL) and add hardened SECURITY DEFINER
-- guest report lookup for FORCE RLS tenant resolution (FR-8.2c).

ALTER TABLE bbt_core.guest_mutation_nonces
  ALTER COLUMN nonce TYPE TEXT USING nonce::text;

ALTER TABLE bbt_core.guest_mutation_nonces
  ADD COLUMN IF NOT EXISTS response_body_json TEXT,
  ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ(3);

CREATE INDEX IF NOT EXISTS guest_mutation_nonces_expires_at_idx
  ON bbt_core.guest_mutation_nonces (expires_at);

-- Narrow SELECT grant on reports for bbt_fn_owner (governed by rls_reports_definer)
GRANT SELECT ON bbt_core.reports TO bbt_fn_owner;

CREATE OR REPLACE FUNCTION bbt_core.fn_guest_report_lookup(p_report_id UUID)
RETURNS TABLE (
  report_id UUID,
  organization_id UUID,
  organization_slug TEXT,
  guest_actor_id UUID,
  guest_token_hash TEXT,
  guest_public_key TEXT,
  state TEXT,
  state_version INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, bbt_core, pg_temp
AS $$
DECLARE
  v_rep RECORD;
  v_org_slug TEXT;
BEGIN
  -- Mandatory first-line GUC reset (SRS FR-8.2c)
  PERFORM pg_catalog.set_config('app.definer_lookup_id', '', true),
          pg_catalog.set_config('app.definer_org_id', '', true),
          pg_catalog.set_config('app.definer_cron_mode', 'OFF', true),
          pg_catalog.set_config('app.definer_public_slug', '', true),
          pg_catalog.set_config('app.quota_exempt_reason', '', true);

  IF p_report_id IS NULL THEN
    RETURN;
  END IF;

  PERFORM pg_catalog.set_config('app.definer_lookup_id', p_report_id::text, true);

  SELECT r.id, r.organization_id, r.guest_actor_id, r.guest_token_hash, r.guest_public_key, r.state::text AS state_text, r.state_version
    INTO v_rep
  FROM bbt_core.reports r
  WHERE r.id = p_report_id
    AND r.guest_actor_id IS NOT NULL
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  PERFORM pg_catalog.set_config('app.definer_org_id', v_rep.organization_id::text, true);
  SELECT o.slug INTO v_org_slug FROM bbt_core.organizations o WHERE o.id = v_rep.organization_id LIMIT 1;

  report_id := v_rep.id;
  organization_id := v_rep.organization_id;
  organization_slug := COALESCE(v_org_slug, '');
  guest_actor_id := v_rep.guest_actor_id;
  guest_token_hash := v_rep.guest_token_hash;
  guest_public_key := v_rep.guest_public_key;
  state := v_rep.state_text;
  state_version := v_rep.state_version;
  RETURN NEXT;
END;
$$;

ALTER FUNCTION bbt_core.fn_guest_report_lookup(UUID) OWNER TO bbt_fn_owner;
REVOKE ALL ON FUNCTION bbt_core.fn_guest_report_lookup(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION bbt_core.fn_guest_report_lookup(UUID) TO bbt_app_runtime;
