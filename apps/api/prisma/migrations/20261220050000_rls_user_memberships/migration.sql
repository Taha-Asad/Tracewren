-- ENABLE + FORCE RLS on bbt_core.user_memberships (Taha decision 2026-12-20, audit #102 F4).
-- user_memberships is the tenant resolver: the session guard must list a user's own memberships
-- before any tenant context exists, so the runtime policy admits
--   (a) rows of the current tenant  (app.current_tenant_id, set by withTenantContext), or
--   (b) the signed-in user's own rows (app.current_user_id, set by withUserContext).
-- Writes are only allowed for the current tenant (WITH CHECK), so a user context alone
-- can never create or move a membership into another organization.
-- Idempotent: policies are recreated with DROP POLICY IF EXISTS (no data is touched).

ALTER TABLE bbt_core.user_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE bbt_core.user_memberships FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rls_user_memberships_runtime ON bbt_core.user_memberships;
CREATE POLICY rls_user_memberships_runtime ON bbt_core.user_memberships
  TO bbt_app_runtime
  USING (
    organization_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid
    OR user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid
  )
  WITH CHECK (organization_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

DROP POLICY IF EXISTS rls_user_memberships_definer ON bbt_core.user_memberships;
CREATE POLICY rls_user_memberships_definer ON bbt_core.user_memberships
  TO bbt_fn_owner
  USING (organization_id = NULLIF(current_setting('app.definer_org_id', true), '')::uuid)
  WITH CHECK (organization_id = NULLIF(current_setting('app.definer_org_id', true), '')::uuid);
