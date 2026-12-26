-- D1 (docs/backlog/D1-previous-plan-report-suggestions.md): a caregiver report keeps where it came from when a plan
-- replace removes the item it was about. The app stamps these columns before it deletes the items, so the same thing
-- happens whether or not care_plan_item_id has its ON DELETE SET NULL key (F-24).
-- previous_plan_item_id has no key: the item is gone, and item ids are never reused.
-- previous_plan_replace_id is SET NULL, not NO ACTION: account deletion removes care_plan_replace_audit first.
ALTER TABLE caregiver_outcome_reports ADD COLUMN IF NOT EXISTS previous_plan_item_id INTEGER;
ALTER TABLE caregiver_outcome_reports ADD COLUMN IF NOT EXISTS previous_plan_replace_id INTEGER;

DO $d1$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.caregiver_outcome_reports'::regclass
      AND conname = 'caregiver_outcome_reports_previous_plan_replace_id_fkey'
  ) THEN
    ALTER TABLE caregiver_outcome_reports
      ADD CONSTRAINT caregiver_outcome_reports_previous_plan_replace_id_fkey
      FOREIGN KEY (previous_plan_replace_id) REFERENCES care_plan_replace_audit(id) ON DELETE SET NULL;
  END IF;
END
$d1$;
