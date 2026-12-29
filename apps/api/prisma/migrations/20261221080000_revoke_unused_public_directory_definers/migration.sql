-- Least privilege for the public program directory (BYP-018 follow-up, audit #140 N2).
-- The application reads the public directory only through bbt_core.fn_public_program_directory(text)
-- (migration 20261221030000_fr24_program_scope_public_directory). The earlier SECURITY DEFINER
-- functions below are no longer called by the app and also return per-program report and member
-- counts, so the runtime role loses EXECUTE on them. The functions are kept (no drop) so this
-- step is reversible with a GRANT; a later contract migration may remove them.
-- REVOKE is idempotent: re-running it on a role without the privilege is a no-op.

REVOKE EXECUTE ON FUNCTION bbt_core.fn_list_public_programs() FROM bbt_app_runtime;
REVOKE EXECUTE ON FUNCTION bbt_core.fn_get_public_program_by_slug(TEXT) FROM bbt_app_runtime;
REVOKE ALL ON FUNCTION bbt_core.fn_list_public_programs() FROM PUBLIC;
REVOKE ALL ON FUNCTION bbt_core.fn_get_public_program_by_slug(TEXT) FROM PUBLIC;
