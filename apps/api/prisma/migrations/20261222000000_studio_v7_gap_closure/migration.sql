-- Studio v7 gap closure (evidence/studio-v7/GAP_REPORT.md). Expand-only and idempotent.
-- G-01/G-14 researcher report context, G-02/G-27 invitation redemption, G-04 recovery codes, G-05 consent
-- records, G-06 in-app inbox (FR-5.6), G-11/G-15 program contact and pause, G-24 certificate inputs (FR-7.7),
-- G-25 acknowledgments.

-- 1. Account tables without tenant data (same model as password_reset_tokens: no RLS, keyed by user).
CREATE TABLE IF NOT EXISTS bbt_core.user_recovery_codes (
  id UUID NOT NULL,
  user_id UUID NOT NULL,
  code_hash CHAR(64) NOT NULL,
  used_at TIMESTAMPTZ(3),
  created_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT user_recovery_codes_pkey PRIMARY KEY (id),
  CONSTRAINT user_recovery_codes_user_id_fkey FOREIGN KEY (user_id) REFERENCES bbt_core.users(id) ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS user_recovery_codes_user_id_code_hash_key ON bbt_core.user_recovery_codes(user_id, code_hash);
GRANT SELECT, INSERT, UPDATE, DELETE ON bbt_core.user_recovery_codes TO bbt_app_runtime;

CREATE TABLE IF NOT EXISTS bbt_core.user_consents (
  id UUID NOT NULL,
  user_id UUID NOT NULL,
  document TEXT NOT NULL,
  version TEXT NOT NULL,
  text_sha256 CHAR(64) NOT NULL,
  accepted_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT user_consents_pkey PRIMARY KEY (id),
  CONSTRAINT user_consents_user_id_fkey FOREIGN KEY (user_id) REFERENCES bbt_core.users(id) ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS user_consents_user_id_document_version_key ON bbt_core.user_consents(user_id, document, version);
-- A consent record is evidence: the runtime role can add one, never change or remove it.
REVOKE ALL ON bbt_core.user_consents FROM PUBLIC;
GRANT SELECT, INSERT ON bbt_core.user_consents TO bbt_app_runtime;

-- 2. Programs: public contact address and pause switch (G-11, G-15).
ALTER TABLE bbt_core.programs ADD COLUMN IF NOT EXISTS contact_email TEXT;
ALTER TABLE bbt_core.programs ADD COLUMN IF NOT EXISTS submissions_paused_at TIMESTAMPTZ(3);

-- 3. Invitations carry what they grant, so redeeming one never trusts the link's query string (G-02, G-27).
ALTER TABLE bbt_core.program_invitations ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'DEFENDER';
ALTER TABLE bbt_core.program_invitations ADD COLUMN IF NOT EXISTS defender_role bbt_core.program_defender_role NOT NULL DEFAULT 'TRIAGER';
ALTER TABLE bbt_core.program_invitations ADD COLUMN IF NOT EXISTS accepted_by_user_id UUID;

-- 4. Audit: the exact inputs of report_chain_hash, so a closure certificate can be recomputed offline (FR-7.7a.2).
-- NULL on rows written before this migration; those reports cannot be exported and the API says so.
ALTER TABLE bbt_core.audit_events ADD COLUMN IF NOT EXISTS report_chain_inputs_json JSONB;

-- 5. Researchers admitted to an invitation-only program (FR-1.5b).
CREATE TABLE IF NOT EXISTS bbt_core.program_researchers (
  program_id UUID NOT NULL,
  user_id UUID NOT NULL,
  organization_id UUID NOT NULL,
  joined_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT program_researchers_pkey PRIMARY KEY (program_id, user_id),
  CONSTRAINT program_researchers_program_id_fkey FOREIGN KEY (program_id) REFERENCES bbt_core.programs(id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT program_researchers_user_id_fkey FOREIGN KEY (user_id) REFERENCES bbt_core.users(id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT program_researchers_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES bbt_core.organizations(id) ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS program_researchers_user_id_idx ON bbt_core.program_researchers(user_id);
CREATE INDEX IF NOT EXISTS program_researchers_organization_id_idx ON bbt_core.program_researchers(organization_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON bbt_core.program_researchers TO bbt_app_runtime;

-- 6. Public thanks to researchers, asked for by the researcher and approved by the team (G-25).
CREATE TABLE IF NOT EXISTS bbt_core.program_acknowledgments (
  id UUID NOT NULL,
  organization_id UUID NOT NULL,
  program_id UUID NOT NULL,
  report_id UUID NOT NULL,
  display_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'REQUESTED',
  requested_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  decided_at TIMESTAMPTZ(3),
  decided_by_user_id UUID,
  CONSTRAINT program_acknowledgments_pkey PRIMARY KEY (id),
  CONSTRAINT program_acknowledgments_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES bbt_core.organizations(id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT program_acknowledgments_program_id_fkey FOREIGN KEY (program_id) REFERENCES bbt_core.programs(id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT program_acknowledgments_report_id_fkey FOREIGN KEY (report_id) REFERENCES bbt_core.reports(id) ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS program_acknowledgments_report_id_key ON bbt_core.program_acknowledgments(report_id);
CREATE INDEX IF NOT EXISTS program_acknowledgments_program_id_status_idx ON bbt_core.program_acknowledgments(program_id, status);
CREATE INDEX IF NOT EXISTS program_acknowledgments_organization_id_idx ON bbt_core.program_acknowledgments(organization_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON bbt_core.program_acknowledgments TO bbt_app_runtime;
GRANT SELECT ON bbt_core.program_acknowledgments TO bbt_fn_owner;

-- 7. In-app inbox (FR-5.6). Class A fields only.
CREATE TABLE IF NOT EXISTS bbt_core.user_notifications (
  id UUID NOT NULL,
  user_id UUID NOT NULL,
  organization_id UUID NOT NULL,
  report_id UUID,
  event_type TEXT NOT NULL,
  display_id TEXT,
  operational_label TEXT,
  from_state TEXT,
  to_state TEXT,
  read_at TIMESTAMPTZ(3),
  archived_at TIMESTAMPTZ(3),
  deleted_at TIMESTAMPTZ(3),
  created_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT user_notifications_pkey PRIMARY KEY (id),
  CONSTRAINT user_notifications_user_id_fkey FOREIGN KEY (user_id) REFERENCES bbt_core.users(id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT user_notifications_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES bbt_core.organizations(id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT user_notifications_report_id_fkey FOREIGN KEY (report_id) REFERENCES bbt_core.reports(id) ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS user_notifications_user_id_created_at_idx ON bbt_core.user_notifications(user_id, created_at);
CREATE INDEX IF NOT EXISTS user_notifications_deleted_at_idx ON bbt_core.user_notifications(deleted_at);
GRANT SELECT, INSERT, UPDATE, DELETE ON bbt_core.user_notifications TO bbt_app_runtime;
GRANT SELECT, DELETE ON bbt_core.user_notifications TO bbt_fn_owner;
-- FOR UPDATE SKIP LOCKED needs UPDATE on at least one column; grant a single column, not the row.
GRANT UPDATE (deleted_at) ON bbt_core.user_notifications TO bbt_fn_owner;

-- 8. ENABLE + FORCE RLS (FR-8.2b).
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['program_researchers', 'program_acknowledgments', 'user_notifications'] LOOP
    EXECUTE format('ALTER TABLE bbt_core.%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('ALTER TABLE bbt_core.%I FORCE ROW LEVEL SECURITY', tbl);
  END LOOP;
  FOREACH tbl IN ARRAY ARRAY['program_researchers', 'program_acknowledgments'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS rls_%s_runtime ON bbt_core.%I', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY rls_%s_runtime ON bbt_core.%I TO bbt_app_runtime
       USING (organization_id = NULLIF(pg_catalog.current_setting(''app.current_tenant_id'', true), '''')::uuid)
       WITH CHECK (organization_id = NULLIF(pg_catalog.current_setting(''app.current_tenant_id'', true), '''')::uuid)',
      tbl, tbl
    );
  END LOOP;
END
$$;

-- A researcher sees which programs admitted them, and nothing else, before any tenant context exists.
DROP POLICY IF EXISTS rls_program_researchers_self ON bbt_core.program_researchers;
CREATE POLICY rls_program_researchers_self ON bbt_core.program_researchers
  FOR SELECT TO bbt_app_runtime
  USING (user_id = NULLIF(pg_catalog.current_setting('app.current_user_id', true), '')::uuid);

-- Public acknowledgments are read by the definer, one organization at a time.
DROP POLICY IF EXISTS rls_program_acknowledgments_definer ON bbt_core.program_acknowledgments;
CREATE POLICY rls_program_acknowledgments_definer ON bbt_core.program_acknowledgments
  FOR SELECT TO bbt_fn_owner
  USING (status = 'PUBLISHED' AND organization_id = NULLIF(pg_catalog.current_setting('app.definer_org_id', true), '')::uuid);

-- FR-5.6c: a tenant transaction may only add notifications; reading and changing them is limited to the owner.
DROP POLICY IF EXISTS rls_user_notifications_insert ON bbt_core.user_notifications;
CREATE POLICY rls_user_notifications_insert ON bbt_core.user_notifications
  FOR INSERT TO bbt_app_runtime
  WITH CHECK (organization_id = NULLIF(pg_catalog.current_setting('app.current_tenant_id', true), '')::uuid);
DROP POLICY IF EXISTS rls_user_notifications_owner_read ON bbt_core.user_notifications;
CREATE POLICY rls_user_notifications_owner_read ON bbt_core.user_notifications
  FOR SELECT TO bbt_app_runtime
  USING (user_id = NULLIF(pg_catalog.current_setting('app.current_user_id', true), '')::uuid);
DROP POLICY IF EXISTS rls_user_notifications_owner_update ON bbt_core.user_notifications;
CREATE POLICY rls_user_notifications_owner_update ON bbt_core.user_notifications
  FOR UPDATE TO bbt_app_runtime
  USING (user_id = NULLIF(pg_catalog.current_setting('app.current_user_id', true), '')::uuid)
  WITH CHECK (user_id = NULLIF(pg_catalog.current_setting('app.current_user_id', true), '')::uuid);
DROP POLICY IF EXISTS rls_user_notifications_cron ON bbt_core.user_notifications;
CREATE POLICY rls_user_notifications_cron ON bbt_core.user_notifications TO bbt_fn_owner
  USING (pg_catalog.current_setting('app.definer_cron_mode', true) = 'ON' AND deleted_at IS NOT NULL)
  WITH CHECK (pg_catalog.current_setting('app.definer_cron_mode', true) = 'ON');

-- 9. Invitation lookup by token preimage: the raw token is hashed inside PostgreSQL, so a stolen token_hash is useless.
GRANT SELECT ON bbt_core.program_invitations TO bbt_fn_owner;
DROP POLICY IF EXISTS rls_program_invitations_token_definer ON bbt_core.program_invitations;
CREATE POLICY rls_program_invitations_token_definer ON bbt_core.program_invitations
  FOR SELECT TO bbt_fn_owner
  USING (token_hash = NULLIF(pg_catalog.current_setting('app.definer_invite_hash', true), ''));

CREATE OR REPLACE FUNCTION bbt_core.fn_invitation_lookup(p_raw_token TEXT)
RETURNS TABLE (
  invitation_id UUID,
  organization_id UUID,
  organization_name TEXT,
  organization_slug TEXT,
  program_id UUID,
  program_name TEXT,
  program_slug TEXT,
  invitee_email TEXT,
  kind TEXT,
  defender_role TEXT,
  expires_at TIMESTAMPTZ(3),
  accepted_at TIMESTAMPTZ(3)
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, bbt_core, pg_temp
AS $$
DECLARE
  v_clean TEXT := trim(COALESCE(p_raw_token, ''));
  v_inv RECORD;
BEGIN
  -- Mandatory first-line GUC reset (SRS FR-8.2c)
  PERFORM pg_catalog.set_config('app.definer_lookup_id', '', true),
          pg_catalog.set_config('app.definer_org_id', '', true),
          pg_catalog.set_config('app.definer_cron_mode', 'OFF', true),
          pg_catalog.set_config('app.definer_public_slug', '', true),
          pg_catalog.set_config('app.definer_public_directory', 'OFF', true),
          pg_catalog.set_config('app.definer_invite_hash', '', true),
          pg_catalog.set_config('app.quota_exempt_reason', '', true);

  IF v_clean !~ '^[0-9a-f]{48}$' THEN
    RETURN;
  END IF;
  PERFORM pg_catalog.set_config('app.definer_invite_hash',
    pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(v_clean, 'UTF8')), 'hex'), true);

  SELECT i.id, i.organization_id, i.program_id, i.invitee_email, i.kind, i.defender_role::text AS defender_role, i.expires_at, i.accepted_at
    INTO v_inv
    FROM bbt_core.program_invitations i
   WHERE i.token_hash = pg_catalog.current_setting('app.definer_invite_hash', true)
   LIMIT 1;
  PERFORM pg_catalog.set_config('app.definer_invite_hash', '', true);
  IF v_inv.id IS NULL THEN
    RETURN;
  END IF;

  PERFORM pg_catalog.set_config('app.definer_org_id', v_inv.organization_id::text, true);
  SELECT o.name, o.slug INTO organization_name, organization_slug FROM bbt_core.organizations o WHERE o.id = v_inv.organization_id;
  SELECT p.name, p.slug INTO program_name, program_slug FROM bbt_core.programs p WHERE p.id = v_inv.program_id AND p.organization_id = v_inv.organization_id;
  PERFORM pg_catalog.set_config('app.definer_org_id', '', true);

  invitation_id := v_inv.id;
  organization_id := v_inv.organization_id;
  program_id := v_inv.program_id;
  invitee_email := v_inv.invitee_email;
  kind := v_inv.kind;
  defender_role := v_inv.defender_role;
  expires_at := v_inv.expires_at;
  accepted_at := v_inv.accepted_at;
  RETURN NEXT;
END;
$$;

-- 10. One report of the signed-in researcher (FR-1.2b), with the same session-token proof as fn_list_hunter_reports.
CREATE OR REPLACE FUNCTION bbt_core.fn_hunter_report_context(p_raw_session_token TEXT, p_report_id UUID)
RETURNS TABLE (report_id UUID, organization_id UUID, organization_slug TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, bbt_core, pg_temp
AS $$
DECLARE
  v_caller_id UUID := NULLIF(pg_catalog.current_setting('app.current_user_id', true), '')::uuid;
  v_clean_token TEXT := trim(COALESCE(p_raw_session_token, ''));
  v_org UUID;
BEGIN
  -- Mandatory first-line GUC reset (SRS FR-8.2c)
  PERFORM pg_catalog.set_config('app.definer_lookup_id', '', true),
          pg_catalog.set_config('app.definer_org_id', '', true),
          pg_catalog.set_config('app.definer_cron_mode', 'OFF', true),
          pg_catalog.set_config('app.definer_public_slug', '', true),
          pg_catalog.set_config('app.definer_public_directory', 'OFF', true),
          pg_catalog.set_config('app.quota_exempt_reason', '', true);

  IF v_caller_id IS NULL OR v_clean_token = '' OR p_report_id IS NULL THEN
    RETURN;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM bbt_core.sessions s
     WHERE s.token_hash = pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(v_clean_token, 'UTF8')), 'hex')
       AND s.user_id = v_caller_id
       AND s.expires_at > NOW()
  ) THEN
    RETURN;
  END IF;

  -- rls_reports_hunter_self_definer only shows rows whose hunter_id is this caller.
  PERFORM pg_catalog.set_config('app.definer_lookup_id', v_caller_id::text, true);
  SELECT r.organization_id INTO v_org FROM bbt_core.reports r WHERE r.id = p_report_id AND r.hunter_id = v_caller_id;
  PERFORM pg_catalog.set_config('app.definer_lookup_id', '', true);
  IF v_org IS NULL THEN
    RETURN;
  END IF;

  PERFORM pg_catalog.set_config('app.definer_org_id', v_org::text, true);
  SELECT o.slug INTO organization_slug FROM bbt_core.organizations o WHERE o.id = v_org;
  PERFORM pg_catalog.set_config('app.definer_org_id', '', true);
  report_id := p_report_id;
  organization_id := v_org;
  RETURN NEXT;
END;
$$;

-- 11. Public directory gains the contact address and the pause flag (new result columns need a new function).
CREATE OR REPLACE FUNCTION bbt_core.fn_public_program_directory_v2(p_slug TEXT DEFAULT NULL)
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
  org_domain_verified BOOLEAN,
  contact_email TEXT,
  submissions_paused BOOLEAN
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
    SELECT p.id, p.organization_id, p.name, p.slug, p.policy_markdown, p.in_scope_assets, p.out_of_scope_assets,
           p.created_at, p.contact_email, p.submissions_paused_at
      FROM bbt_core.programs p
     WHERE p.visibility = 'PUBLIC'
       AND (v_clean_slug = '' OR p.slug = v_clean_slug)
     ORDER BY p.created_at DESC
     LIMIT 200
  LOOP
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
      contact_email := v_prog.contact_email;
      submissions_paused := v_prog.submissions_paused_at IS NOT NULL;
      RETURN NEXT;
    END IF;
  END LOOP;

  PERFORM pg_catalog.set_config('app.definer_org_id', '', true),
          pg_catalog.set_config('app.definer_public_directory', 'OFF', true);
END;
$$;

-- 12. Published thanks of one public program. No report id, title or severity leaves the function.
CREATE OR REPLACE FUNCTION bbt_core.fn_public_program_acknowledgments(p_slug TEXT)
RETURNS TABLE (display_name TEXT, acknowledged_at TIMESTAMPTZ(3))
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
    SELECT a.display_name, a.decided_at
      FROM bbt_core.program_acknowledgments a
     WHERE a.program_id = v_prog.id AND a.organization_id = v_prog.organization_id AND a.status = 'PUBLISHED'
     ORDER BY a.decided_at DESC
     LIMIT 200;
  PERFORM pg_catalog.set_config('app.definer_org_id', '', true);
END;
$$;

-- 13. FR-5.6d: soft-deleted inbox rows are a bounded purge target of the hourly job.
CREATE OR REPLACE FUNCTION bbt_core.fn_cron_purge_deleted_notifications(p_now TIMESTAMPTZ, p_retention INTERVAL, p_limit INTEGER DEFAULT 200)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, bbt_core, pg_temp
AS $$
DECLARE
  v_ids UUID[];
BEGIN
  PERFORM pg_catalog.set_config('app.definer_lookup_id', '', true),
          pg_catalog.set_config('app.definer_org_id', '', true),
          pg_catalog.set_config('app.definer_cron_mode', 'OFF', true),
          pg_catalog.set_config('app.definer_public_slug', '', true),
          pg_catalog.set_config('app.quota_exempt_reason', '', true);
  IF p_now IS NULL OR p_retention IS NULL OR p_retention < interval '1 hour' OR p_limit < 1 OR p_limit > 200 THEN
    RAISE EXCEPTION 'fn_cron_purge_deleted_notifications: arguments out of range' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_catalog.set_config('app.definer_cron_mode', 'ON', true);
  SELECT COALESCE(array_agg(q.id), '{}') INTO v_ids FROM (
    SELECT n.id FROM bbt_core.user_notifications n
     WHERE n.deleted_at IS NOT NULL AND n.deleted_at <= p_now - p_retention
     ORDER BY n.deleted_at ASC
     LIMIT p_limit + 1
     FOR UPDATE SKIP LOCKED
  ) q;
  DELETE FROM bbt_core.user_notifications WHERE id = ANY (v_ids[1:p_limit]);
  PERFORM pg_catalog.set_config('app.definer_cron_mode', 'OFF', true);
  RETURN jsonb_build_object('purged', LEAST(cardinality(v_ids), p_limit), 'has_more', cardinality(v_ids) > p_limit);
END;
$$;

-- 14. Ownership bracket: CREATE is granted only for the transfer (audit #151 F1).
GRANT CREATE ON SCHEMA bbt_core TO bbt_fn_owner;
ALTER FUNCTION bbt_core.fn_invitation_lookup(TEXT) OWNER TO bbt_fn_owner;
ALTER FUNCTION bbt_core.fn_hunter_report_context(TEXT, UUID) OWNER TO bbt_fn_owner;
ALTER FUNCTION bbt_core.fn_public_program_directory_v2(TEXT) OWNER TO bbt_fn_owner;
ALTER FUNCTION bbt_core.fn_public_program_acknowledgments(TEXT) OWNER TO bbt_fn_owner;
ALTER FUNCTION bbt_core.fn_cron_purge_deleted_notifications(TIMESTAMPTZ, INTERVAL, INTEGER) OWNER TO bbt_fn_owner;
REVOKE CREATE ON SCHEMA bbt_core FROM bbt_fn_owner;

REVOKE ALL ON FUNCTION bbt_core.fn_invitation_lookup(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION bbt_core.fn_hunter_report_context(TEXT, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION bbt_core.fn_public_program_directory_v2(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION bbt_core.fn_public_program_acknowledgments(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION bbt_core.fn_cron_purge_deleted_notifications(TIMESTAMPTZ, INTERVAL, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION bbt_core.fn_invitation_lookup(TEXT) TO bbt_app_runtime;
GRANT EXECUTE ON FUNCTION bbt_core.fn_hunter_report_context(TEXT, UUID) TO bbt_app_runtime;
GRANT EXECUTE ON FUNCTION bbt_core.fn_public_program_directory_v2(TEXT) TO bbt_app_runtime;
GRANT EXECUTE ON FUNCTION bbt_core.fn_public_program_acknowledgments(TEXT) TO bbt_app_runtime;
GRANT EXECUTE ON FUNCTION bbt_core.fn_cron_purge_deleted_notifications(TIMESTAMPTZ, INTERVAL, INTEGER) TO bbt_app_runtime;
