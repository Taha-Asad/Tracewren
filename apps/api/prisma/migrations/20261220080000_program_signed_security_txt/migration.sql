-- Signed RFC 9116 security.txt manifests per program (SRS FR-2.1, FR-2.2, FR-2.3).
-- Expand-only: adds nullable columns and a new SECURITY DEFINER lookup. Nothing is dropped or rewritten.

ALTER TABLE bbt_core.programs ADD COLUMN IF NOT EXISTS security_txt_cleartext TEXT;
ALTER TABLE bbt_core.programs ADD COLUMN IF NOT EXISTS security_txt_sha256 TEXT;
ALTER TABLE bbt_core.programs ADD COLUMN IF NOT EXISTS security_txt_signer_user_id UUID;
ALTER TABLE bbt_core.programs ADD COLUMN IF NOT EXISTS security_txt_signer_fingerprint TEXT;
ALTER TABLE bbt_core.programs ADD COLUMN IF NOT EXISTS security_txt_signer_public_key TEXT;
ALTER TABLE bbt_core.programs ADD COLUMN IF NOT EXISTS security_txt_signed_at TIMESTAMPTZ(3);
ALTER TABLE bbt_core.programs ADD COLUMN IF NOT EXISTS security_txt_expires_at TIMESTAMPTZ(3);

-- A stored manifest is all-or-nothing, with well-formed digests. Every column is tested with IS NOT NULL
-- explicitly: a bare `col ~ regex` is NULL for a NULL column, and a CHECK that evaluates to NULL passes.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conname = 'programs_security_txt_complete_chk'
      AND conrelid = 'bbt_core.programs'::regclass
  ) THEN
    ALTER TABLE bbt_core.programs ADD CONSTRAINT programs_security_txt_complete_chk CHECK (
      (security_txt_cleartext IS NULL
        AND security_txt_sha256 IS NULL
        AND security_txt_signer_user_id IS NULL
        AND security_txt_signer_fingerprint IS NULL
        AND security_txt_signer_public_key IS NULL
        AND security_txt_signed_at IS NULL
        AND security_txt_expires_at IS NULL)
      OR
      (security_txt_cleartext IS NOT NULL
        AND security_txt_sha256 IS NOT NULL
        AND security_txt_sha256 ~ '^[0-9a-f]{64}$'
        AND security_txt_signer_user_id IS NOT NULL
        AND security_txt_signer_fingerprint IS NOT NULL
        AND security_txt_signer_fingerprint ~ '^[0-9a-f]{64}$'
        AND security_txt_signer_public_key IS NOT NULL
        AND security_txt_signed_at IS NOT NULL
        AND security_txt_expires_at IS NOT NULL
        AND security_txt_expires_at > security_txt_signed_at)
    );
  END IF;
END
$$;

-- Public, unauthenticated lookup of a program's signed manifest. Reuses the narrow single-slug
-- policy rls_programs_public_keyring_definer (visibility = PUBLIC and slug = app.definer_public_slug)
-- and the single-org organizations policy; never enables cron mode.
CREATE OR REPLACE FUNCTION bbt_core.fn_public_security_txt_lookup(p_slug TEXT)
RETURNS TABLE (
  program_slug TEXT,
  organization_name TEXT,
  organization_domain TEXT,
  domain_verified BOOLEAN,
  security_txt_cleartext TEXT,
  security_txt_sha256 TEXT,
  signer_fingerprint TEXT,
  signer_public_key TEXT,
  signed_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, bbt_core, pg_temp
AS $$
DECLARE
  v_clean_slug TEXT := lower(trim(COALESCE(p_slug, '')));
  v_prog RECORD;
  v_org RECORD;
  v_org_found BOOLEAN := false;
BEGIN
  PERFORM pg_catalog.set_config('app.definer_lookup_id', '', true),
          pg_catalog.set_config('app.definer_org_id', '', true),
          pg_catalog.set_config('app.definer_cron_mode', 'OFF', true),
          pg_catalog.set_config('app.definer_public_slug', '', true),
          pg_catalog.set_config('app.quota_exempt_reason', '', true);

  IF v_clean_slug = '' THEN
    RETURN;
  END IF;

  PERFORM pg_catalog.set_config('app.definer_public_slug', v_clean_slug, true);

  SELECT p.organization_id, p.slug, p.security_txt_cleartext, p.security_txt_sha256,
         p.security_txt_signer_fingerprint, p.security_txt_signer_public_key,
         p.security_txt_signed_at, p.security_txt_expires_at
    INTO v_prog
  FROM bbt_core.programs p
  WHERE p.slug = v_clean_slug
    AND p.visibility = 'PUBLIC'
    AND p.security_txt_cleartext IS NOT NULL
  LIMIT 1;

  IF NOT FOUND THEN
    PERFORM pg_catalog.set_config('app.definer_public_slug', '', true);
    RETURN;
  END IF;

  PERFORM pg_catalog.set_config('app.definer_org_id', v_prog.organization_id::text, true);

  SELECT o.name, o.domain, o.domain_verified, (o.onboarding_completed_at IS NOT NULL) AS activated
    INTO v_org
  FROM bbt_core.organizations o
  WHERE o.id = v_prog.organization_id
  LIMIT 1;
  v_org_found := FOUND;

  PERFORM pg_catalog.set_config('app.definer_public_slug', '', true),
          pg_catalog.set_config('app.definer_org_id', '', true);

  IF NOT v_org_found OR NOT COALESCE(v_org.activated, false) THEN
    RETURN;
  END IF;

  program_slug := v_prog.slug;
  organization_name := v_org.name;
  organization_domain := v_org.domain;
  domain_verified := v_org.domain_verified;
  security_txt_cleartext := v_prog.security_txt_cleartext;
  security_txt_sha256 := v_prog.security_txt_sha256;
  signer_fingerprint := v_prog.security_txt_signer_fingerprint;
  signer_public_key := v_prog.security_txt_signer_public_key;
  signed_at := v_prog.security_txt_signed_at;
  expires_at := v_prog.security_txt_expires_at;
  RETURN NEXT;
END;
$$;

ALTER FUNCTION bbt_core.fn_public_security_txt_lookup(TEXT) OWNER TO bbt_fn_owner;
REVOKE ALL ON FUNCTION bbt_core.fn_public_security_txt_lookup(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION bbt_core.fn_public_security_txt_lookup(TEXT) TO bbt_app_runtime;
