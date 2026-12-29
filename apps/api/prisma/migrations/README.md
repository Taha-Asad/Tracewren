# Prisma Migrations — Authoring & Managed PostgreSQL (Neon) Rules

## Adding a Future `SECURITY DEFINER` Function (FR-8.2a / FR-8.2c)

Migration `20261221100000_finalize_schema_create_revoke` revokes `CREATE` on `public` and `bbt_core` from `PUBLIC`, `bbt_app_runtime`, and `bbt_fn_owner` so the database stays hardened under SRS `FR-8.2a`.

On managed PostgreSQL providers (such as **Neon**), Prisma migrations run as a non-superuser `CREATEROLE` owner rather than PostgreSQL `SUPERUSER`. PostgreSQL requires the target owner (`bbt_fn_owner`) to hold `CREATE` on `bbt_core` at the moment `ALTER FUNCTION ... OWNER TO bbt_fn_owner` executes, or it fails with `42501: permission denied for schema bbt_core`.

Therefore, **every future migration that transfers a function to `bbt_fn_owner` MUST bracket the transfer with a temporary grant and immediate revoke**:

```sql
CREATE OR REPLACE FUNCTION bbt_core.fn_example(...)
RETURNS ...
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, bbt_core, pg_temp
AS $$ ... $$;

-- Bracket ownership transfer for non-superuser managed PostgreSQL (e.g. Neon):
GRANT CREATE ON SCHEMA bbt_core TO bbt_fn_owner;
ALTER FUNCTION bbt_core.fn_example(...) OWNER TO bbt_fn_owner;
REVOKE CREATE ON SCHEMA bbt_core FROM bbt_fn_owner;

REVOKE ALL ON FUNCTION bbt_core.fn_example(...) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION bbt_core.fn_example(...) TO bbt_app_runtime;
```

This pattern is verified automatically by `apps/api/test/live-pg/run-live-pg.sh`.

## Managed PostgreSQL (Neon) Runtime Role Note

- Run `prisma migrate deploy` using `DIRECT_DATABASE_URL` (the migration owner role).
- Configure the application's runtime `DATABASE_URL` to connect as a dedicated **non-superuser login role** that is a member of `bbt_app_runtime` (not the schema/migration owner), so `FORCE ROW LEVEL SECURITY` applies to every runtime query:
  ```sql
  CREATE ROLE bbt_runtime_login LOGIN PASSWORD '<strong-password>' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS IN ROLE bbt_app_runtime;
  ```

## Links Between Tenant Tables (FR-1.1, DEC-052)

A foreign key between two tables that both have `organization_id` must include it: `(organization_id, x_id) REFERENCES parent (organization_id, id)`. With `ON DELETE SET NULL`, name the column by hand, `ON DELETE SET NULL (x_id)`: Prisma leaves it out, and the delete would then try to empty `organization_id`. `test/live-pg/rls-checks.sql` (check 9) fails on both mistakes.
