-- Hourly lifecycle scheduler (SRS FR-5.4, Section 2.6; DEC-028).
-- Expand-only: new nullable columns, cron-mode RLS policies for bbt_fn_owner, and two SECURITY DEFINER
-- entrypoints. Report state changes are NOT made here: they need signed audit rows, which only the API
-- can produce (DEC-028), so Phase 1 returns the overdue report ids and the API closes them per tenant.

ALTER TABLE bbt_core.upload_reservations ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ(3);
-- Alert once per breached SLA target instead of every hour.
ALTER TABLE bbt_core.reports ADD COLUMN IF NOT EXISTS sla_triage_alerted_at TIMESTAMPTZ(3);
ALTER TABLE bbt_core.reports ADD COLUMN IF NOT EXISTS sla_remediation_alerted_at TIMESTAMPTZ(3);

-- Cron-mode policies. app.definer_cron_mode is only ever set to 'ON' inside the two functions below,
-- after the mandatory GUC reset; the policies apply to bbt_fn_owner only, so a runtime session that
-- sets the GUC itself gains nothing.
GRANT SELECT, DELETE ON bbt_core.submission_sessions, bbt_core.guest_mutation_nonces TO bbt_fn_owner;
-- FOR UPDATE SKIP LOCKED needs UPDATE on at least one column; grant a single column, not the row.
GRANT UPDATE (expires_at) ON bbt_core.submission_sessions, bbt_core.guest_mutation_nonces TO bbt_fn_owner;
GRANT SELECT, UPDATE ON bbt_core.upload_reservations TO bbt_fn_owner;
GRANT UPDATE (r2_used_bytes) ON bbt_core.organizations TO bbt_fn_owner;

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['submission_sessions', 'guest_mutation_nonces', 'upload_reservations', 'organizations'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS rls_%s_cron ON bbt_core.%I', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY rls_%s_cron ON bbt_core.%I TO bbt_fn_owner
       USING (pg_catalog.current_setting(''app.definer_cron_mode'', true) = ''ON'')
       WITH CHECK (pg_catalog.current_setting(''app.definer_cron_mode'', true) = ''ON'')',
      tbl, tbl
    );
  END LOOP;
END
$$;

-- Phase 1: purge expired sessions and nonces, list overdue reports, claim expired upload reservations.
CREATE OR REPLACE FUNCTION bbt_core.fn_cron_evaluate_overdue_deadlines(
  p_now TIMESTAMPTZ,
  p_deadline_limit INTEGER DEFAULT 50,
  p_r2_claim_limit INTEGER DEFAULT 10,
  p_purge_limit INTEGER DEFAULT 200
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, bbt_core, pg_temp
AS $$
DECLARE
  v_session_ids UUID[];
  v_nonce_probe INTEGER;
  v_nonces_deleted INTEGER;
  v_purge_more BOOLEAN;
  v_deadlines JSONB;
  v_deadline_count INTEGER;
  v_claims JSONB;
  v_claim_ids UUID[];
  v_r2_more BOOLEAN;
BEGIN
  PERFORM pg_catalog.set_config('app.definer_lookup_id', '', true),
          pg_catalog.set_config('app.definer_org_id', '', true),
          pg_catalog.set_config('app.definer_cron_mode', 'OFF', true),
          pg_catalog.set_config('app.definer_public_slug', '', true),
          pg_catalog.set_config('app.quota_exempt_reason', '', true);

  IF p_now IS NULL OR p_deadline_limit < 1 OR p_deadline_limit > 50
     OR p_r2_claim_limit < 1 OR p_r2_claim_limit > 10 OR p_purge_limit < 1 OR p_purge_limit > 200 THEN
    RAISE EXCEPTION 'fn_cron_evaluate_overdue_deadlines: limits out of range' USING ERRCODE = '22023';
  END IF;

  -- Duplicate concurrent triggers exit immediately.
  IF NOT pg_catalog.pg_try_advisory_xact_lock(889001) THEN
    RETURN jsonb_build_object('locked', false);
  END IF;

  PERFORM pg_catalog.set_config('app.definer_cron_mode', 'ON', true);

  -- Expired submission sessions (limit + 1 to detect backlog).
  SELECT COALESCE(array_agg(id), '{}') INTO v_session_ids FROM (
    SELECT s.id FROM bbt_core.submission_sessions s
    WHERE s.expires_at < p_now
    ORDER BY s.expires_at ASC
    LIMIT p_purge_limit + 1
    FOR UPDATE SKIP LOCKED
  ) q;
  v_purge_more := cardinality(v_session_ids) > p_purge_limit;
  DELETE FROM bbt_core.submission_sessions WHERE id = ANY (v_session_ids[1:p_purge_limit]);

  -- Expired guest mutation nonces (composite key report_id, nonce).
  SELECT COUNT(*) INTO v_nonce_probe FROM (
    SELECT 1 FROM bbt_core.guest_mutation_nonces n
    WHERE n.expires_at IS NOT NULL AND n.expires_at < p_now
    LIMIT p_purge_limit + 1
  ) q;
  v_purge_more := v_purge_more OR v_nonce_probe > p_purge_limit;
  WITH doomed AS (
    SELECT n.report_id, n.nonce FROM bbt_core.guest_mutation_nonces n
    WHERE n.expires_at IS NOT NULL AND n.expires_at < p_now
    ORDER BY n.expires_at ASC
    LIMIT p_purge_limit
    FOR UPDATE SKIP LOCKED
  )
  DELETE FROM bbt_core.guest_mutation_nonces g
   USING doomed d
   WHERE g.report_id = d.report_id AND g.nonce = d.nonce;
  GET DIAGNOSTICS v_nonces_deleted = ROW_COUNT;

  -- Overdue deadlines (read only; the API locks, re-checks and closes them with signed audit rows).
  SELECT COALESCE(jsonb_agg(jsonb_build_object('report_id', q.id, 'organization_id', q.organization_id) ORDER BY q.id), '[]'::jsonb),
         COUNT(*)
    INTO v_deadlines, v_deadline_count
  FROM (
    SELECT r.id, r.organization_id FROM bbt_core.reports r
    WHERE r.capacity_deadline_paused = false
      AND (
        (r.state = 'NEED_MORE_INFO' AND r.info_timeout_due <= p_now)
        OR (r.state = 'RETEST_PENDING' AND r.retest_timeout_due <= p_now)
        OR (r.state IN ('NEW', 'TRIAGING') AND r.sla_triage_due <= p_now AND r.sla_triage_alerted_at IS NULL)
        OR (r.state IN ('ACCEPTED', 'FIX_PROPOSED') AND r.sla_remediation_due <= p_now AND r.sla_remediation_alerted_at IS NULL)
      )
    ORDER BY r.id ASC
    LIMIT p_deadline_limit + 1
  ) q;
  IF v_deadline_count > p_deadline_limit THEN
    v_deadlines := v_deadlines - p_deadline_limit; -- drop the probe row (last element)
  END IF;

  -- Claim expired or lease-timed-out upload reservations with a fresh 2-minute lease.
  SELECT COALESCE(array_agg(reservation_id), '{}') INTO v_claim_ids FROM (
    SELECT u.reservation_id FROM bbt_core.upload_reservations u
    WHERE (u.status IN ('RESERVED', 'DELETE_FAILED') AND u.expires_at <= p_now)
       OR (u.status = 'DELETING' AND u.claim_expires_at <= p_now)
    ORDER BY u.reservation_id ASC
    LIMIT p_r2_claim_limit + 1
    FOR UPDATE SKIP LOCKED
  ) q;
  v_r2_more := cardinality(v_claim_ids) > p_r2_claim_limit;

  WITH claimed AS (
    UPDATE bbt_core.upload_reservations u
       SET status = 'DELETING',
           claim_id = gen_random_uuid(),
           claim_expires_at = p_now + interval '2 minutes'
     WHERE u.reservation_id = ANY (v_claim_ids[1:p_r2_claim_limit])
    RETURNING u.reservation_id, u.claim_id, u.organization_id, u.r2_object_key, u.exact_ciphertext_bytes
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'reservation_id', reservation_id,
           'claim_id', claim_id,
           'organization_id', organization_id,
           'r2_object_key', r2_object_key,
           'exact_ciphertext_bytes', exact_ciphertext_bytes
         ) ORDER BY reservation_id), '[]'::jsonb)
    INTO v_claims
  FROM claimed;

  PERFORM pg_catalog.set_config('app.definer_cron_mode', 'OFF', true);

  RETURN jsonb_build_object(
    'locked', true,
    'purged_sessions', LEAST(cardinality(v_session_ids), p_purge_limit),
    'purged_nonces', v_nonces_deleted,
    'deadlines', v_deadlines,
    'claims', v_claims,
    'has_more_deadline_backlog', v_deadline_count > p_deadline_limit,
    'has_more_r2_backlog', v_r2_more,
    'has_more_purge_backlog', v_purge_more,
    'has_more_backlog', (v_deadline_count > p_deadline_limit) OR v_r2_more OR v_purge_more
  );
END;
$$;

-- Phase 3: finalize one batch of R2 deletions. Bytes are credited strictly once, only when this claim
-- moves the row DELETING -> DELETED; a superseded claim matches 0 rows and credits 0 bytes.
CREATE OR REPLACE FUNCTION bbt_core.fn_cron_finalize_r2_deletions(p_results JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, bbt_core, pg_temp
AS $$
DECLARE
  v_item JSONB;
  v_res RECORD;
  v_deleted INTEGER := 0;
  v_failed INTEGER := 0;
  v_credited BIGINT := 0;
BEGIN
  PERFORM pg_catalog.set_config('app.definer_lookup_id', '', true),
          pg_catalog.set_config('app.definer_org_id', '', true),
          pg_catalog.set_config('app.definer_cron_mode', 'OFF', true),
          pg_catalog.set_config('app.definer_public_slug', '', true),
          pg_catalog.set_config('app.quota_exempt_reason', '', true);

  IF p_results IS NULL OR jsonb_typeof(p_results) <> 'array' OR jsonb_array_length(p_results) > 10 THEN
    RAISE EXCEPTION 'fn_cron_finalize_r2_deletions: expected an array of at most 10 results' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_catalog.set_config('app.definer_cron_mode', 'ON', true);

  -- Canonical lock order: 1. cluster_storage_state -> 2. organizations ORDER BY id.
  PERFORM 1 FROM bbt_core.cluster_storage_state WHERE singleton_id = 1 FOR UPDATE;
  PERFORM 1 FROM bbt_core.organizations o
   WHERE o.id IN (
     SELECT u.organization_id FROM bbt_core.upload_reservations u
      WHERE u.reservation_id IN (SELECT (e->>'reservation_id')::uuid FROM jsonb_array_elements(p_results) e)
   )
   ORDER BY o.id ASC
   FOR UPDATE;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_results) LOOP
    IF COALESCE((v_item->>'deleted')::boolean, false) THEN
      UPDATE bbt_core.upload_reservations u
         SET status = 'DELETED', deleted_at = now(), claim_id = NULL, claim_expires_at = NULL
       WHERE u.reservation_id = (v_item->>'reservation_id')::uuid
         AND u.status = 'DELETING'
         AND u.claim_id = (v_item->>'claim_id')::uuid
      RETURNING u.organization_id, u.exact_ciphertext_bytes INTO v_res;
      IF FOUND THEN
        v_deleted := v_deleted + 1;
        v_credited := v_credited + v_res.exact_ciphertext_bytes;
        UPDATE bbt_core.organizations
           SET r2_used_bytes = GREATEST(0, r2_used_bytes - v_res.exact_ciphertext_bytes)
         WHERE id = v_res.organization_id;
        UPDATE bbt_core.cluster_storage_state
           SET total_r2_allocated_bytes = GREATEST(0, total_r2_allocated_bytes - v_res.exact_ciphertext_bytes)
         WHERE singleton_id = 1;
      END IF;
    ELSE
      UPDATE bbt_core.upload_reservations u
         SET status = 'DELETE_FAILED', claim_id = NULL, claim_expires_at = NULL
       WHERE u.reservation_id = (v_item->>'reservation_id')::uuid
         AND u.status = 'DELETING'
         AND u.claim_id = (v_item->>'claim_id')::uuid;
      IF FOUND THEN
        v_failed := v_failed + 1;
      END IF;
    END IF;
  END LOOP;

  PERFORM pg_catalog.set_config('app.definer_cron_mode', 'OFF', true);
  RETURN jsonb_build_object('deleted', v_deleted, 'failed', v_failed, 'credited_bytes', v_credited);
END;
$$;

ALTER FUNCTION bbt_core.fn_cron_evaluate_overdue_deadlines(TIMESTAMPTZ, INTEGER, INTEGER, INTEGER) OWNER TO bbt_fn_owner;
ALTER FUNCTION bbt_core.fn_cron_finalize_r2_deletions(JSONB) OWNER TO bbt_fn_owner;
REVOKE ALL ON FUNCTION bbt_core.fn_cron_evaluate_overdue_deadlines(TIMESTAMPTZ, INTEGER, INTEGER, INTEGER) FROM PUBLIC;
REVOKE ALL ON FUNCTION bbt_core.fn_cron_finalize_r2_deletions(JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION bbt_core.fn_cron_evaluate_overdue_deadlines(TIMESTAMPTZ, INTEGER, INTEGER, INTEGER) TO bbt_app_runtime;
GRANT EXECUTE ON FUNCTION bbt_core.fn_cron_finalize_r2_deletions(JSONB) TO bbt_app_runtime;
