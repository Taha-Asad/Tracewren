-- Finalize FR-8.2a schema hardening after all SECURITY DEFINER functions have been
-- transferred to bbt_fn_owner (required for non-superuser managed PostgreSQL such as Neon).
--
-- IMPORTANT FOR FUTURE MIGRATIONS (Audit #151 F1):
-- Because bbt_fn_owner no longer holds CREATE on bbt_core after this migration, any future
-- migration that adds a SECURITY DEFINER function and runs `ALTER FUNCTION ... OWNER TO bbt_fn_owner`
-- on non-superuser managed PostgreSQL (e.g. Neon) MUST bracket the ownership transfer in the same
-- migration file (see prisma/migrations/README.md):
--
--   GRANT CREATE ON SCHEMA bbt_core TO bbt_fn_owner;
--   ALTER FUNCTION bbt_core.fn_<name>(...) OWNER TO bbt_fn_owner;
--   REVOKE CREATE ON SCHEMA bbt_core FROM bbt_fn_owner;
--
REVOKE CREATE ON SCHEMA public FROM PUBLIC, bbt_app_runtime, bbt_fn_owner;
REVOKE CREATE ON SCHEMA bbt_core FROM PUBLIC, bbt_app_runtime, bbt_fn_owner;
