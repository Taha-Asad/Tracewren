-- DEC-049: a company's own banner for its program page. One small picture per program, in its own table so that reading
-- programs never loads it. Adds only, so it is safe to run again and the version now running keeps working.
CREATE TABLE IF NOT EXISTS bbt_core.program_banners (
  program_id UUID NOT NULL,
  organization_id UUID NOT NULL,
  content_type TEXT NOT NULL,
  bytes BYTEA NOT NULL,
  sha256 TEXT NOT NULL,
  updated_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT program_banners_pkey PRIMARY KEY (program_id),
  CONSTRAINT program_banners_type_check CHECK (content_type IN ('image/webp', 'image/jpeg')),
  CONSTRAINT program_banners_size_check CHECK (octet_length(bytes) BETWEEN 1 AND 512000),
  CONSTRAINT program_banners_program_id_fkey FOREIGN KEY (program_id) REFERENCES bbt_core.programs(id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT program_banners_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES bbt_core.organizations(id) ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS program_banners_organization_id_idx ON bbt_core.program_banners(organization_id);
REVOKE ALL ON bbt_core.program_banners FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON bbt_core.program_banners TO bbt_app_runtime;
GRANT SELECT ON bbt_core.program_banners TO bbt_fn_owner;

ALTER TABLE bbt_core.program_banners ENABLE ROW LEVEL SECURITY;
ALTER TABLE bbt_core.program_banners FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS rls_program_banners_runtime ON bbt_core.program_banners;
CREATE POLICY rls_program_banners_runtime ON bbt_core.program_banners TO bbt_app_runtime
  USING (organization_id = NULLIF(pg_catalog.current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (organization_id = NULLIF(pg_catalog.current_setting('app.current_tenant_id', true), '')::uuid);
DROP POLICY IF EXISTS rls_program_banners_definer ON bbt_core.program_banners;
CREATE POLICY rls_program_banners_definer ON bbt_core.program_banners
  FOR SELECT TO bbt_fn_owner
  USING (organization_id = NULLIF(pg_catalog.current_setting('app.definer_org_id', true), '')::uuid);

-- The banner of one PUBLIC program. Without p_with_bytes only its fingerprint is read.
CREATE OR REPLACE FUNCTION bbt_core.fn_public_program_banner(p_slug TEXT, p_with_bytes BOOLEAN)
RETURNS TABLE (content_type TEXT, sha256 TEXT, bytes BYTEA)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, bbt_core, pg_temp
AS $$
DECLARE
  v_clean_slug TEXT := lower(trim(COALESCE(p_slug, '')));
  v_prog RECORD;
BEGIN
  -- Mandatory first-line GUC reset (SRS FR-8.2c)
  PERFORM pg_catalog.set_config('app.definer_lookup_id', '', true),
          pg_catalog.set_config('app.definer_org_id', '', true),
          pg_catalog.set_config('app.definer_cron_mode', 'OFF', true),
          pg_catalog.set_config('app.definer_public_slug', '', true),
          pg_catalog.set_config('app.definer_public_directory', 'OFF', true),
          pg_catalog.set_config('app.quota_exempt_reason', '', true);
  IF v_clean_slug = '' THEN
    RETURN;
  END IF;
  PERFORM pg_catalog.set_config('app.definer_public_slug', v_clean_slug, true);
  SELECT p.id, p.organization_id INTO v_prog FROM bbt_core.programs p WHERE p.slug = v_clean_slug AND p.visibility = 'PUBLIC' LIMIT 1;
  PERFORM pg_catalog.set_config('app.definer_public_slug', '', true);
  IF v_prog.id IS NULL THEN
    RETURN;
  END IF;
  PERFORM pg_catalog.set_config('app.definer_org_id', v_prog.organization_id::text, true);
  RETURN QUERY
    SELECT b.content_type, b.sha256, CASE WHEN p_with_bytes THEN b.bytes END
      FROM bbt_core.program_banners b
     WHERE b.program_id = v_prog.id AND b.organization_id = v_prog.organization_id;
  PERFORM pg_catalog.set_config('app.definer_org_id', '', true);
END;
$$;

GRANT CREATE ON SCHEMA bbt_core TO bbt_fn_owner;
ALTER FUNCTION bbt_core.fn_public_program_banner(TEXT, BOOLEAN) OWNER TO bbt_fn_owner;
REVOKE CREATE ON SCHEMA bbt_core FROM bbt_fn_owner;
REVOKE ALL ON FUNCTION bbt_core.fn_public_program_banner(TEXT, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION bbt_core.fn_public_program_banner(TEXT, BOOLEAN) TO bbt_app_runtime;
