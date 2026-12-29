-- FR-5.4: the hourly cron delivers pending Class A notifications instead of waiting for an admin.
-- The cron lists which tenants have pending rows through this definer function (read-only, cron mode),
-- then delivers each tenant's rows in that tenant's own RLS context as the runtime role.

GRANT SELECT ON bbt_core.notification_outbox TO bbt_fn_owner;

DROP POLICY IF EXISTS rls_notification_outbox_cron_read ON bbt_core.notification_outbox;
CREATE POLICY rls_notification_outbox_cron_read ON bbt_core.notification_outbox
  FOR SELECT TO bbt_fn_owner
  USING (pg_catalog.current_setting('app.definer_cron_mode', true) = 'ON');

CREATE OR REPLACE FUNCTION bbt_core.fn_cron_outbox_tenants(p_limit INTEGER DEFAULT 20)
RETURNS SETOF UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, bbt_core, pg_temp
AS $$
BEGIN
  PERFORM pg_catalog.set_config('app.definer_lookup_id', '', true),
          pg_catalog.set_config('app.definer_org_id', '', true),
          pg_catalog.set_config('app.definer_public_slug', '', true),
          pg_catalog.set_config('app.definer_cron_mode', 'ON', true);
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 200 THEN
    RAISE EXCEPTION 'fn_cron_outbox_tenants: invalid limit' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
    SELECT n.organization_id
      FROM bbt_core.notification_outbox n
     WHERE n.status = 'PENDING'
     GROUP BY n.organization_id
     ORDER BY MIN(n.created_at)
     LIMIT p_limit;
  PERFORM pg_catalog.set_config('app.definer_cron_mode', 'OFF', true);
END;
$$;

ALTER FUNCTION bbt_core.fn_cron_outbox_tenants(INTEGER) OWNER TO bbt_fn_owner;
REVOKE ALL ON FUNCTION bbt_core.fn_cron_outbox_tenants(INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION bbt_core.fn_cron_outbox_tenants(INTEGER) TO bbt_app_runtime;
