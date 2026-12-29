-- Audit #117 (handoff #121) follow-up. Idempotent: CREATE OR REPLACE / ALTER only.
-- F1: fn_cron_resume_capacity_pauses chose candidates before taking the locks. It now re-reads the tenant's
--     usage after locking the organization row (READ COMMITTED: each statement sees the latest committed
--     row) and skips the tenant if a concurrent write pushed it back over a threshold. Only reports the
--     UPDATE actually changed are counted.
-- F2: fn_enforce_tenant_db_quota gets pg_temp last in its search_path, like the sibling functions, so a
--     temporary object can never shadow a catalog or bbt_core name.

CREATE OR REPLACE FUNCTION bbt_core.fn_cron_resume_capacity_pauses(p_now TIMESTAMPTZ, p_limit INTEGER DEFAULT 200)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, bbt_core, pg_temp
AS $$
DECLARE
  v_row      RECORD;
  v_resumed  INTEGER := 0;
  v_changed  INTEGER;
  v_has_room BOOLEAN;
BEGIN
  PERFORM pg_catalog.set_config('app.definer_lookup_id', '', true),
          pg_catalog.set_config('app.definer_org_id', '', true),
          pg_catalog.set_config('app.definer_public_slug', '', true),
          pg_catalog.set_config('app.quota_exempt_reason', '', true),
          pg_catalog.set_config('app.definer_cron_mode', 'ON', true);

  IF p_now IS NULL OR p_limit IS NULL OR p_limit < 1 OR p_limit > 1000 THEN
    RAISE EXCEPTION 'fn_cron_resume_capacity_pauses: invalid arguments' USING ERRCODE = '22023';
  END IF;

  -- Canonical lock order: organizations, then reports, each by id.
  FOR v_row IN
    SELECT r.id AS report_id, r.organization_id
      FROM bbt_core.reports r
      JOIN bbt_core.organizations o ON o.id = r.organization_id
     WHERE r.capacity_deadline_paused = true
       AND o.db_intake_bytes_used < (o.db_intake_quota_bytes * 95) / 100
       AND o.db_reserve_bytes_used < o.db_reserve_quota_bytes
     ORDER BY r.organization_id, r.id
     LIMIT p_limit
  LOOP
    PERFORM pg_catalog.set_config('app.definer_org_id', v_row.organization_id::text, true);

    -- Lock the tenant row, then decide on the values read under that lock.
    SELECT (o.db_intake_bytes_used < (o.db_intake_quota_bytes * 95) / 100
            AND o.db_reserve_bytes_used < o.db_reserve_quota_bytes)
      INTO v_has_room
      FROM bbt_core.organizations o
     WHERE o.id = v_row.organization_id
       FOR UPDATE;
    CONTINUE WHEN v_has_room IS NOT TRUE;

    PERFORM 1 FROM bbt_core.reports WHERE id = v_row.report_id FOR UPDATE;

    UPDATE bbt_core.reports r
       SET capacity_deadline_paused = false,
           capacity_paused_at = NULL,
           info_timeout_due = CASE
             WHEN r.state = 'NEED_MORE_INFO' AND r.info_timeout_due IS NOT NULL THEN
               GREATEST(r.info_timeout_due + (p_now - COALESCE(r.capacity_paused_at, p_now)), p_now + interval '7 days')
             ELSE r.info_timeout_due END,
           retest_timeout_due = CASE
             WHEN r.state = 'RETEST_PENDING' AND r.retest_timeout_due IS NOT NULL THEN
               GREATEST(r.retest_timeout_due + (p_now - COALESCE(r.capacity_paused_at, p_now)), p_now + interval '7 days')
             ELSE r.retest_timeout_due END,
           updated_at = p_now
     WHERE r.id = v_row.report_id AND r.capacity_deadline_paused = true;
    GET DIAGNOSTICS v_changed = ROW_COUNT;
    v_resumed := v_resumed + v_changed;
  END LOOP;

  PERFORM pg_catalog.set_config('app.definer_org_id', '', true),
          pg_catalog.set_config('app.definer_cron_mode', 'OFF', true);
  RETURN v_resumed;
END;
$$;

ALTER FUNCTION bbt_core.fn_cron_resume_capacity_pauses(TIMESTAMPTZ, INTEGER) OWNER TO bbt_fn_owner;
REVOKE ALL ON FUNCTION bbt_core.fn_cron_resume_capacity_pauses(TIMESTAMPTZ, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION bbt_core.fn_cron_resume_capacity_pauses(TIMESTAMPTZ, INTEGER) TO bbt_app_runtime;

ALTER FUNCTION bbt_core.fn_enforce_tenant_db_quota() SET search_path = pg_catalog, bbt_core, pg_temp;
