-- FR-8.4 / SRS Section 2.6: resume capacity-paused deadlines once the tenant has room again.
-- A report paused by a quota rejection resumes when its tenant's intake pool is back below 95% and its
-- security reserve is not exhausted. The open deadline moves to
--   GREATEST(due + (now - capacity_paused_at), now + 7 days)
-- (info_timeout_due for NEED_MORE_INFO, retest_timeout_due for RETEST_PENDING). Called by the hourly cron.

GRANT UPDATE (capacity_deadline_paused, capacity_paused_at, info_timeout_due, retest_timeout_due, updated_at)
  ON bbt_core.reports TO bbt_fn_owner;

CREATE OR REPLACE FUNCTION bbt_core.fn_cron_resume_capacity_pauses(p_now TIMESTAMPTZ, p_limit INTEGER DEFAULT 200)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, bbt_core, pg_temp
AS $$
DECLARE
  v_row     RECORD;
  v_resumed INTEGER := 0;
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
    SELECT r.id AS report_id, r.organization_id, r.state, r.capacity_paused_at
      FROM bbt_core.reports r
      JOIN bbt_core.organizations o ON o.id = r.organization_id
     WHERE r.capacity_deadline_paused = true
       AND o.db_intake_bytes_used < (o.db_intake_quota_bytes * 95) / 100
       AND o.db_reserve_bytes_used < o.db_reserve_quota_bytes
     ORDER BY r.organization_id, r.id
     LIMIT p_limit
  LOOP
    PERFORM pg_catalog.set_config('app.definer_org_id', v_row.organization_id::text, true);
    PERFORM 1 FROM bbt_core.organizations WHERE id = v_row.organization_id FOR UPDATE;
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
    v_resumed := v_resumed + 1;
  END LOOP;

  PERFORM pg_catalog.set_config('app.definer_org_id', '', true),
          pg_catalog.set_config('app.definer_cron_mode', 'OFF', true);
  RETURN v_resumed;
END;
$$;

ALTER FUNCTION bbt_core.fn_cron_resume_capacity_pauses(TIMESTAMPTZ, INTEGER) OWNER TO bbt_fn_owner;
REVOKE ALL ON FUNCTION bbt_core.fn_cron_resume_capacity_pauses(TIMESTAMPTZ, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION bbt_core.fn_cron_resume_capacity_pauses(TIMESTAMPTZ, INTEGER) TO bbt_app_runtime;
