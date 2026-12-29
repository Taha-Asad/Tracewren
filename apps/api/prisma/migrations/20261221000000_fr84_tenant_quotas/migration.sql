-- FR-8.4 / SRS Section 2.6: per-tenant logical DB quotas (intake pool + security reserve) and R2 accounting.
-- Expand-only and idempotent: adds two usage counters, seeds the cluster singleton, installs one trigger
-- function on the tracked tables. No column or table is dropped.

-- 1. Cluster singleton (lock order step 1). Without this row R2 reservations cannot be charged.
INSERT INTO bbt_core.cluster_storage_state (singleton_id) VALUES (1) ON CONFLICT (singleton_id) DO NOTHING;

-- 2. Usage counters next to the existing quota columns.
ALTER TABLE bbt_core.organizations ADD COLUMN IF NOT EXISTS db_intake_bytes_used BIGINT NOT NULL DEFAULT 0;
ALTER TABLE bbt_core.organizations ADD COLUMN IF NOT EXISTS db_reserve_bytes_used BIGINT NOT NULL DEFAULT 0;

-- Definer functions (guest actions, cron) write tracked rows as bbt_fn_owner; the trigger runs as the writer.
GRANT UPDATE (db_intake_bytes_used, db_reserve_bytes_used) ON bbt_core.organizations TO bbt_fn_owner;

-- 3. Trigger: delta = pg_column_size(NEW) - pg_column_size(OLD), charged to the row's tenant and bucket.
--   Bucket A (intake, 20 MiB): programs, submission_sessions, upload_reservations, reports, attachments,
--     researcher-authored RESEARCHER_ORG messages, researcher-submitted retest evidence.
--     New intake rows (INSERT into programs/submission_sessions/upload_reservations/reports/attachments) stop at
--     95% (NEW_REPORT_INTAKE_QUOTA_EXCEEDED, 413); researcher responses and updates may use the final 5%
--     (TENANT_INTAKE_QUOTA_EXCEEDED, 413).
--   Bucket B (security reserve, db_reserve_quota_bytes): audit heads and events, CVSS history, internal or
--     defender messages, remediation records, defender retest evidence, guest mutation nonces.
--     Non-Priority-0 writes stop at quota - 300 KiB (SECURITY_RESERVE_PRIORITY0_ONLY, 413); writes marked
--     with app.quota_priority0 = 'ON' may use the floor up to the quota (TENANT_SECURITY_RESERVE_EXHAUSTED, 507).
--   READ_ONLY_CAPACITY_LOCK: once the reserve is full, every growing write fails with
--     TENANT_SECURITY_RESERVE_EXHAUSTED (507), except the capacity-pause metadata update below.
--   Exemption: with app.quota_exempt_reason = 'CAPACITY_DEADLINE_PAUSE', an UPDATE on reports that changes only
--     capacity_deadline_paused, capacity_paused_at and updated_at is recorded without a quota check.
--   Messages are prefixed 'BBT_QUOTA:' so the API maps only real trigger errors.
--   Fail closed: a growing write whose tenant row is not visible to the writer raises
--     TENANT_QUOTA_ACCOUNTING_UNAVAILABLE instead of going uncounted.
CREATE OR REPLACE FUNCTION bbt_core.fn_enforce_tenant_db_quota()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, bbt_core
AS $$
DECLARE
  v_row        RECORD;
  v_org_id     UUID;
  v_delta      BIGINT;
  v_bucket     TEXT;
  v_new_intake BOOLEAN := false;
  v_org        RECORD;
  v_ceiling    BIGINT;
  v_code       TEXT;
  v_exempt     BOOLEAN := false;
BEGIN
  IF TG_OP = 'DELETE' THEN v_row := OLD; ELSE v_row := NEW; END IF;

  v_delta := COALESCE(CASE WHEN TG_OP = 'DELETE' THEN 0 ELSE pg_column_size(NEW) END, 0)
           - COALESCE(CASE WHEN TG_OP = 'INSERT' THEN 0 ELSE pg_column_size(OLD) END, 0);
  IF v_delta = 0 THEN
    RETURN NULL;
  END IF;

  CASE TG_TABLE_NAME
    WHEN 'programs', 'submission_sessions', 'upload_reservations', 'reports' THEN
      v_bucket := 'INTAKE';
      v_org_id := v_row.organization_id;
      v_new_intake := (TG_OP = 'INSERT');
    WHEN 'attachments' THEN
      v_bucket := 'INTAKE';
      v_new_intake := (TG_OP = 'INSERT');
    WHEN 'discussion_messages' THEN
      v_bucket := CASE WHEN v_row.lane = 'RESEARCHER_ORG' AND v_row.sender_actor_type IN ('GUEST', 'HUNTER')
                       THEN 'INTAKE' ELSE 'RESERVE' END;
    WHEN 'retest_evidence' THEN
      v_bucket := CASE WHEN v_row.verifier_actor_type IN ('GUEST', 'HUNTER') THEN 'INTAKE' ELSE 'RESERVE' END;
    WHEN 'organization_audit_heads', 'audit_events' THEN
      v_bucket := 'RESERVE';
      v_org_id := v_row.organization_id;
    ELSE
      -- cvss_assessment_history, remediation_records, guest_mutation_nonces
      v_bucket := 'RESERVE';
  END CASE;

  IF v_org_id IS NULL THEN
    SELECT r.organization_id INTO v_org_id FROM bbt_core.reports r WHERE r.id = v_row.report_id;
  END IF;

  IF TG_TABLE_NAME = 'reports' AND TG_OP = 'UPDATE'
     AND pg_catalog.current_setting('app.quota_exempt_reason', true) = 'CAPACITY_DEADLINE_PAUSE'
     AND (to_jsonb(NEW) - ARRAY['capacity_deadline_paused', 'capacity_paused_at', 'updated_at'])
         = (to_jsonb(OLD) - ARRAY['capacity_deadline_paused', 'capacity_paused_at', 'updated_at']) THEN
    v_exempt := true;
  END IF;

  IF v_org_id IS NOT NULL THEN
    SELECT o.db_intake_bytes_used, o.db_reserve_bytes_used, o.db_intake_quota_bytes, o.db_reserve_quota_bytes
      INTO v_org
      FROM bbt_core.organizations o
     WHERE o.id = v_org_id
       FOR UPDATE;
  END IF;

  IF v_org_id IS NULL OR v_org IS NULL THEN
    IF v_delta > 0 THEN
      RAISE EXCEPTION 'BBT_QUOTA:TENANT_QUOTA_ACCOUNTING_UNAVAILABLE' USING ERRCODE = 'P0001';
    END IF;
    RETURN NULL; -- a credit for a row the writer cannot attribute stays charged (conservative)
  END IF;

  IF v_delta > 0 AND NOT v_exempt THEN
    IF v_org.db_reserve_bytes_used >= v_org.db_reserve_quota_bytes THEN
      RAISE EXCEPTION 'BBT_QUOTA:TENANT_SECURITY_RESERVE_EXHAUSTED' USING ERRCODE = 'P0001';
    END IF;

    IF v_bucket = 'INTAKE' THEN
      IF v_new_intake THEN
        v_ceiling := (v_org.db_intake_quota_bytes * 95) / 100;
        v_code := 'NEW_REPORT_INTAKE_QUOTA_EXCEEDED';
      ELSE
        v_ceiling := v_org.db_intake_quota_bytes;
        v_code := 'TENANT_INTAKE_QUOTA_EXCEEDED';
      END IF;
      IF v_org.db_intake_bytes_used + v_delta > v_ceiling THEN
        RAISE EXCEPTION 'BBT_QUOTA:%', v_code USING ERRCODE = 'P0001';
      END IF;
    ELSE
      IF pg_catalog.current_setting('app.quota_priority0', true) = 'ON' THEN
        v_ceiling := v_org.db_reserve_quota_bytes;
        v_code := 'TENANT_SECURITY_RESERVE_EXHAUSTED';
      ELSE
        v_ceiling := v_org.db_reserve_quota_bytes - 307200;
        v_code := 'SECURITY_RESERVE_PRIORITY0_ONLY';
      END IF;
      IF v_org.db_reserve_bytes_used + v_delta > v_ceiling THEN
        RAISE EXCEPTION 'BBT_QUOTA:%', v_code USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END IF;

  IF v_bucket = 'INTAKE' THEN
    UPDATE bbt_core.organizations
       SET db_intake_bytes_used = GREATEST(0, db_intake_bytes_used + v_delta)
     WHERE id = v_org_id;
  ELSE
    UPDATE bbt_core.organizations
       SET db_reserve_bytes_used = GREATEST(0, db_reserve_bytes_used + v_delta)
     WHERE id = v_org_id;
  END IF;

  RETURN NULL;
END;
$$;

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'programs', 'submission_sessions', 'upload_reservations', 'reports', 'attachments',
    'discussion_messages', 'retest_evidence', 'organization_audit_heads', 'audit_events',
    'cvss_assessment_history', 'remediation_records', 'guest_mutation_nonces'
  ] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_enforce_tenant_db_quota ON bbt_core.%I', t);
    EXECUTE format(
      'CREATE TRIGGER trg_enforce_tenant_db_quota AFTER INSERT OR UPDATE OR DELETE ON bbt_core.%I '
      'FOR EACH ROW EXECUTE FUNCTION bbt_core.fn_enforce_tenant_db_quota()', t);
  END LOOP;
END
$$;

-- 4. Backfill existing usage so live tenants start from their real footprint.
UPDATE bbt_core.organizations o
   SET db_intake_bytes_used =
         COALESCE((SELECT SUM(pg_column_size(p.*)) FROM bbt_core.programs p WHERE p.organization_id = o.id), 0)
       + COALESCE((SELECT SUM(pg_column_size(s.*)) FROM bbt_core.submission_sessions s WHERE s.organization_id = o.id), 0)
       + COALESCE((SELECT SUM(pg_column_size(u.*)) FROM bbt_core.upload_reservations u WHERE u.organization_id = o.id), 0)
       + COALESCE((SELECT SUM(pg_column_size(r.*)) FROM bbt_core.reports r WHERE r.organization_id = o.id), 0)
       + COALESCE((SELECT SUM(pg_column_size(a.*)) FROM bbt_core.attachments a JOIN bbt_core.reports r ON r.id = a.report_id WHERE r.organization_id = o.id), 0)
       + COALESCE((SELECT SUM(pg_column_size(d.*)) FROM bbt_core.discussion_messages d JOIN bbt_core.reports r ON r.id = d.report_id
                    WHERE r.organization_id = o.id AND d.lane = 'RESEARCHER_ORG' AND d.sender_actor_type IN ('GUEST', 'HUNTER')), 0)
       + COALESCE((SELECT SUM(pg_column_size(e.*)) FROM bbt_core.retest_evidence e JOIN bbt_core.reports r ON r.id = e.report_id
                    WHERE r.organization_id = o.id AND e.verifier_actor_type IN ('GUEST', 'HUNTER')), 0),
       db_reserve_bytes_used =
         COALESCE((SELECT SUM(pg_column_size(h.*)) FROM bbt_core.organization_audit_heads h WHERE h.organization_id = o.id), 0)
       + COALESCE((SELECT SUM(pg_column_size(ev.*)) FROM bbt_core.audit_events ev WHERE ev.organization_id = o.id), 0)
       + COALESCE((SELECT SUM(pg_column_size(c.*)) FROM bbt_core.cvss_assessment_history c JOIN bbt_core.reports r ON r.id = c.report_id WHERE r.organization_id = o.id), 0)
       + COALESCE((SELECT SUM(pg_column_size(d.*)) FROM bbt_core.discussion_messages d JOIN bbt_core.reports r ON r.id = d.report_id
                    WHERE r.organization_id = o.id AND NOT (d.lane = 'RESEARCHER_ORG' AND d.sender_actor_type IN ('GUEST', 'HUNTER'))), 0)
       + COALESCE((SELECT SUM(pg_column_size(m.*)) FROM bbt_core.remediation_records m JOIN bbt_core.reports r ON r.id = m.report_id WHERE r.organization_id = o.id), 0)
       + COALESCE((SELECT SUM(pg_column_size(e.*)) FROM bbt_core.retest_evidence e JOIN bbt_core.reports r ON r.id = e.report_id
                    WHERE r.organization_id = o.id AND e.verifier_actor_type NOT IN ('GUEST', 'HUNTER')), 0)
       + COALESCE((SELECT SUM(pg_column_size(n.*)) FROM bbt_core.guest_mutation_nonces n JOIN bbt_core.reports r ON r.id = n.report_id WHERE r.organization_id = o.id), 0);
