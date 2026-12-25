-- DEC-047: a program names the one repository its fixes come from, and each fix keeps the repository it was checked in.
-- Adds nullable columns only, so it is safe to run again and older rows stay valid.
ALTER TABLE "bbt_core"."programs" ADD COLUMN IF NOT EXISTS "github_repo" TEXT;
ALTER TABLE "bbt_core"."programs" ADD COLUMN IF NOT EXISTS "github_branch" TEXT;
ALTER TABLE "bbt_core"."remediation_records" ADD COLUMN IF NOT EXISTS "repo_name" TEXT;
