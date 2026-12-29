-- DEC-048: a report's files are kept in separate areas, and the proof of a configuration fix belongs to its attempt.
-- Adds nullable columns only, so it is safe to run again and the version now running keeps working.
--   RESEARCHER   sent by the researcher
--   TEAM_SHARED  sent by the team to the researcher
--   TEAM_ONLY    kept by the team, never listed for the researcher
--   FIX_PROOF    proof of a configuration fix, never listed for the researcher
-- NULL means the file is older than this change. Those were all sealed to the researcher as well.
ALTER TABLE "bbt_core"."upload_reservations" ADD COLUMN IF NOT EXISTS "area" TEXT;
ALTER TABLE "bbt_core"."attachments" ADD COLUMN IF NOT EXISTS "area" TEXT;
ALTER TABLE "bbt_core"."attachments" ADD COLUMN IF NOT EXISTS "remediation_record_id" UUID;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'upload_reservations_area_check') THEN
    ALTER TABLE "bbt_core"."upload_reservations" ADD CONSTRAINT "upload_reservations_area_check"
      CHECK ("area" IN ('RESEARCHER', 'TEAM_SHARED', 'TEAM_ONLY', 'FIX_PROOF'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'attachments_area_check') THEN
    ALTER TABLE "bbt_core"."attachments" ADD CONSTRAINT "attachments_area_check"
      CHECK ("area" IN ('RESEARCHER', 'TEAM_SHARED', 'TEAM_ONLY', 'FIX_PROOF'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'attachments_remediation_record_id_fkey') THEN
    ALTER TABLE "bbt_core"."attachments" ADD CONSTRAINT "attachments_remediation_record_id_fkey"
      FOREIGN KEY ("remediation_record_id") REFERENCES "bbt_core"."remediation_records"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS "attachments_remediation_record_id_idx" ON "bbt_core"."attachments"("remediation_record_id");

-- Older files: the audit log holds one ATTACHMENT_COMMITTED event for each, in the same order, and says who added it.
-- A report where the two counts differ is left alone; its files stay NULL.
WITH files AS (
  SELECT id, report_id, row_number() OVER (PARTITION BY report_id ORDER BY created_at, id) AS n, count(*) OVER (PARTITION BY report_id) AS total
    FROM "bbt_core"."attachments"
), events AS (
  SELECT report_id, actor_type, row_number() OVER (PARTITION BY report_id ORDER BY tenant_seq_no) AS n, count(*) OVER (PARTITION BY report_id) AS total
    FROM "bbt_core"."audit_events" WHERE action = 'ATTACHMENT_COMMITTED' AND report_id IS NOT NULL
)
UPDATE "bbt_core"."attachments" a
   SET "area" = CASE WHEN e.actor_type::text = 'DEFENDER' THEN 'TEAM_SHARED' ELSE 'RESEARCHER' END
  FROM files f JOIN events e ON e.report_id = f.report_id AND e.n = f.n AND e.total = f.total
 WHERE a.id = f.id AND a."area" IS NULL;
