-- FR-7.6 / FR-7.4: keep the mandatory Class C justification for reopening a closed report and for
-- closing an unverified retest on timeout. The transition API validated the ciphertext but stored
-- nothing, so the justification the SRS makes mandatory was discarded. Expand-only and append-only:
-- the runtime role may read and insert rows, never update or delete them.

CREATE TABLE IF NOT EXISTS bbt_core.report_transition_justifications (
  "id"                       UUID           NOT NULL,
  "report_id"                UUID           NOT NULL,
  "actor_user_id"            UUID           NOT NULL,
  "action"                   TEXT           NOT NULL,
  "from_state"               TEXT           NOT NULL,
  "to_state"                 TEXT           NOT NULL,
  "state_version"            INTEGER        NOT NULL,
  "justification_ciphertext" TEXT           NOT NULL, -- Class C (program recipients + recovery key only)
  "created_at"               TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "report_transition_justifications_pkey" PRIMARY KEY ("id")
);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'report_transition_justifications_report_id_fkey') THEN
    ALTER TABLE bbt_core.report_transition_justifications
      ADD CONSTRAINT "report_transition_justifications_report_id_fkey" FOREIGN KEY ("report_id")
      REFERENCES bbt_core.reports("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'report_transition_justifications_actor_user_id_fkey') THEN
    ALTER TABLE bbt_core.report_transition_justifications
      ADD CONSTRAINT "report_transition_justifications_actor_user_id_fkey" FOREIGN KEY ("actor_user_id")
      REFERENCES bbt_core.users("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS report_transition_justifications_report_id_idx
  ON bbt_core.report_transition_justifications (report_id);

GRANT SELECT, INSERT ON bbt_core.report_transition_justifications TO bbt_app_runtime;

ALTER TABLE bbt_core.report_transition_justifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE bbt_core.report_transition_justifications FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rls_report_transition_justifications_runtime ON bbt_core.report_transition_justifications;
CREATE POLICY rls_report_transition_justifications_runtime ON bbt_core.report_transition_justifications
  TO bbt_app_runtime
  USING (EXISTS (
    SELECT 1 FROM bbt_core.reports r
    WHERE r.id = report_transition_justifications.report_id
      AND r.organization_id = NULLIF(pg_catalog.current_setting('app.current_tenant_id', true), '')::uuid
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM bbt_core.reports r
    WHERE r.id = report_transition_justifications.report_id
      AND r.organization_id = NULLIF(pg_catalog.current_setting('app.current_tenant_id', true), '')::uuid
  ));
