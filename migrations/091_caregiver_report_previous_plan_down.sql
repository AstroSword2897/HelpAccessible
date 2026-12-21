-- D1: undo 091. Reports from a previous plan then look like reports that never named a plan item.
ALTER TABLE caregiver_outcome_reports DROP CONSTRAINT IF EXISTS caregiver_outcome_reports_previous_plan_replace_id_fkey;
ALTER TABLE caregiver_outcome_reports DROP COLUMN IF EXISTS previous_plan_replace_id;
ALTER TABLE caregiver_outcome_reports DROP COLUMN IF EXISTS previous_plan_item_id;
