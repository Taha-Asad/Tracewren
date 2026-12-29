-- FR-1.1 (DEC-052): a row may only point to a program, report or submission session of its own organization.
-- Until now each link was checked by id alone. Row-level security checks the row that is written, not the row it
-- points to, so the database accepted a link into another organization.
--
-- Everything happens in one block, so it is applied completely or not at all.

DO $$
DECLARE
  link RECORD;
  tbl TEXT;
  wrong BIGINT;
  -- Every table read or changed here. FORCE row-level security also binds the table owner, and would hide the very
  -- rows that have to be checked, so it is lifted for the owner inside this block and put back at its end.
  tables CONSTANT TEXT[] := ARRAY['programs','reports','submission_sessions','program_banners','program_invitations','program_defenders',
    'upload_reservations','audit_events','notification_outbox','program_researchers','program_acknowledgments','user_notifications'];
BEGIN
  FOREACH tbl IN ARRAY tables LOOP
    EXECUTE format('ALTER TABLE bbt_core.%I NO FORCE ROW LEVEL SECURITY', tbl);
  END LOOP;

  CREATE UNIQUE INDEX "programs_organization_id_id_key" ON "bbt_core"."programs"("organization_id", "id");
  CREATE UNIQUE INDEX "submission_sessions_organization_id_id_key" ON "bbt_core"."submission_sessions"("organization_id", "id");
  CREATE UNIQUE INDEX "reports_organization_id_id_key" ON "bbt_core"."reports"("organization_id", "id");
  CREATE UNIQUE INDEX "program_banners_organization_id_program_id_key" ON "bbt_core"."program_banners"("organization_id", "program_id");
  CREATE UNIQUE INDEX "program_acknowledgments_organization_id_report_id_key" ON "bbt_core"."program_acknowledgments"("organization_id", "report_id");

  FOR link IN
    SELECT * FROM (VALUES
      ('program_banners',         'program_id',             'programs',            'CASCADE'),
      ('program_invitations',     'program_id',             'programs',            'CASCADE'),
      ('program_defenders',       'program_id',             'programs',            'CASCADE'),
      ('program_researchers',     'program_id',             'programs',            'CASCADE'),
      ('program_acknowledgments', 'program_id',             'programs',            'CASCADE'),
      ('submission_sessions',     'program_id',             'programs',            'CASCADE'),
      ('reports',                 'program_id',             'programs',            'RESTRICT'),
      ('reports',                 'duplicate_of_report_id', 'reports',             'SET NULL'),
      ('upload_reservations',     'report_id',              'reports',             'CASCADE'),
      ('upload_reservations',     'submission_session_id',  'submission_sessions', 'SET NULL'),
      ('program_acknowledgments', 'report_id',              'reports',             'CASCADE'),
      ('user_notifications',      'report_id',              'reports',             'CASCADE'),
      ('audit_events',            'report_id',              'reports',             'SET NULL'),
      ('notification_outbox',     'report_id',              'reports',             'SET NULL')
    ) AS v(child, col, parent, on_delete)
  LOOP
    EXECUTE format('SELECT count(*) FROM bbt_core.%I c JOIN bbt_core.%I p ON p.id = c.%I WHERE p.organization_id <> c.organization_id',
                   link.child, link.parent, link.col) INTO wrong;
    IF wrong > 0 THEN
      RAISE EXCEPTION '% row(s) in %.% point to another organization. Correct them, then run this migration again.', wrong, link.child, link.col;
    END IF;

    EXECUTE format('ALTER TABLE bbt_core.%I DROP CONSTRAINT %I', link.child, link.child || '_' || link.col || '_fkey');
    -- SET NULL names its column: without that it would also empty organization_id, which is required.
    EXECUTE format('ALTER TABLE bbt_core.%I ADD CONSTRAINT %I FOREIGN KEY (organization_id, %I) REFERENCES bbt_core.%I (organization_id, id) ON DELETE %s ON UPDATE CASCADE',
                   link.child, link.child || '_organization_id_' || link.col || '_fkey', link.col, link.parent,
                   CASE link.on_delete WHEN 'SET NULL' THEN format('SET NULL (%I)', link.col) ELSE link.on_delete END);
  END LOOP;

  FOREACH tbl IN ARRAY tables LOOP
    EXECUTE format('ALTER TABLE bbt_core.%I FORCE ROW LEVEL SECURITY', tbl);
  END LOOP;
END;
$$;
