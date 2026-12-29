-- Every report gets one stored number (for example ND-01) when it is created, whichever way it arrives.
-- Until now only the seed path stored one; the list worked the rest out from their position on the page,
-- so the same number could mean another report after a new one arrived. Safe to run again.

-- A number is unique inside one workspace. The old index was unique across all workspaces, which row-level
-- security hides from the inserting tenant: a clash there would refuse a report for no visible reason.
CREATE UNIQUE INDEX IF NOT EXISTS "reports_organization_id_display_id_key" ON "bbt_core"."reports"("organization_id", "display_id");
DROP INDEX IF EXISTS "bbt_core"."reports_display_id_key";

-- Both functions run with the rights of the inserting role, inside its tenant: no privilege of their own.
-- Prefix rule as in src/reports/display-id.ts: initials of several words, else the first four letters.
CREATE OR REPLACE FUNCTION bbt_core.fn_next_report_number(p_organization_id UUID, p_program_name TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, bbt_core
AS $$
DECLARE
  v_words TEXT[];
  v_prefix TEXT;
  v_next INTEGER;
BEGIN
  v_words := array_remove(regexp_split_to_array(regexp_replace(coalesce(p_program_name, ''), '[^[:alnum:][:space:]_-]', '', 'g'), '[[:space:]_-]+'), '');
  IF coalesce(array_length(v_words, 1), 0) > 1 THEN
    SELECT left(upper(string_agg(left(w, 1), '' ORDER BY i)), 4) INTO v_prefix FROM unnest(v_words) WITH ORDINALITY AS t(w, i);
  ELSE
    v_prefix := upper(left(coalesce(v_words[1], 'BBT'), 4));
  END IF;
  -- Two reports arriving together in one workspace take their numbers one after the other.
  PERFORM pg_advisory_xact_lock(hashtextextended('report-number:' || p_organization_id::text, 0));
  SELECT coalesce(max(CASE WHEN substr(r.display_id, length(v_prefix) + 2) ~ '^[0-9]{1,9}$' THEN substr(r.display_id, length(v_prefix) + 2)::integer END), 0) + 1
    INTO v_next
    FROM bbt_core.reports r
   WHERE r.organization_id = p_organization_id AND left(r.display_id, length(v_prefix) + 1) = v_prefix || '-';
  RETURN v_prefix || '-' || CASE WHEN v_next < 10 THEN '0' ELSE '' END || v_next;
END;
$$;
REVOKE ALL ON FUNCTION bbt_core.fn_next_report_number(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION bbt_core.fn_next_report_number(UUID, TEXT) TO bbt_app_runtime;

CREATE OR REPLACE FUNCTION bbt_core.fn_assign_report_display_id()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, bbt_core
AS $$
BEGIN
  IF NEW.display_id IS NULL THEN
    NEW.display_id := bbt_core.fn_next_report_number(NEW.organization_id, (SELECT p.name FROM bbt_core.programs p WHERE p.id = NEW.program_id));
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION bbt_core.fn_assign_report_display_id() FROM PUBLIC;

DROP TRIGGER IF EXISTS trg_assign_report_display_id ON bbt_core.reports;
CREATE TRIGGER trg_assign_report_display_id BEFORE INSERT ON bbt_core.reports
  FOR EACH ROW EXECUTE FUNCTION bbt_core.fn_assign_report_display_id();

-- Number the reports that have none, oldest first. FORCE row-level security also binds the table owner,
-- so it is lifted for the owner only, inside this one block, and put back before the block ends.
DO $$
DECLARE
  r RECORD;
BEGIN
  ALTER TABLE bbt_core.reports NO FORCE ROW LEVEL SECURITY;
  ALTER TABLE bbt_core.programs NO FORCE ROW LEVEL SECURITY;
  FOR r IN SELECT x.id, x.organization_id, p.name FROM bbt_core.reports x JOIN bbt_core.programs p ON p.id = x.program_id
           WHERE x.display_id IS NULL ORDER BY x.created_at, x.id LOOP
    UPDATE bbt_core.reports SET display_id = bbt_core.fn_next_report_number(r.organization_id, r.name) WHERE id = r.id;
  END LOOP;
  ALTER TABLE bbt_core.programs FORCE ROW LEVEL SECURITY;
  ALTER TABLE bbt_core.reports FORCE ROW LEVEL SECURITY;
END;
$$;
