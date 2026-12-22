-- D1: undo 091, putting back what a report from a previous plan held before it
-- (docs/backlog/D1-previous-plan-report-suggestions.md §3).
-- With no foreign key on care_plan_item_id (a db:push database), a replace used to leave the old item id in place, so
-- it is copied back. With a key there (valid or NOT VALID), SET NULL had cleared it, and the old id would be refused,
-- so it stays empty.
DO $d1down$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'caregiver_outcome_reports' AND column_name = 'previous_plan_item_id'
  ) AND NOT EXISTS (
    SELECT 1 FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
    WHERE c.conrelid = 'public.caregiver_outcome_reports'::regclass AND c.contype = 'f' AND a.attname = 'care_plan_item_id'
  ) THEN
    UPDATE caregiver_outcome_reports
    SET care_plan_item_id = previous_plan_item_id
    WHERE previous_plan_item_id IS NOT NULL AND care_plan_item_id IS NULL;
  END IF;
END
$d1down$;

ALTER TABLE caregiver_outcome_reports DROP CONSTRAINT IF EXISTS caregiver_outcome_reports_previous_plan_replace_id_fkey;
ALTER TABLE caregiver_outcome_reports DROP COLUMN IF EXISTS previous_plan_replace_id;
ALTER TABLE caregiver_outcome_reports DROP COLUMN IF EXISTS previous_plan_item_id;
