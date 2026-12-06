-- ADR-019 §4 / feedback consolidation package 4: a caregiver's report about trying an idea ("Tried it", "Helped",
-- "Didn't help", "Not a fit", "Needs support"). Kept apart from intervention_completions: a report is outcome context,
-- not a completion, and no BLM, crisis or rule-effectiveness code reads this table. No free text is stored.
CREATE TABLE IF NOT EXISTS caregiver_outcome_reports (
  id SERIAL PRIMARY KEY,
  child_id INTEGER NOT NULL REFERENCES child_profiles(id) ON DELETE CASCADE,
  intervention_id TEXT NOT NULL,
  care_plan_item_id INTEGER REFERENCES care_plan_items(id) ON DELETE SET NULL,
  report TEXT NOT NULL,
  reported_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Separate statements so the check also lands on a table db:push created first; drop first to stay re-runnable.
ALTER TABLE caregiver_outcome_reports DROP CONSTRAINT IF EXISTS caregiver_outcome_reports_report_known;
ALTER TABLE caregiver_outcome_reports
  ADD CONSTRAINT caregiver_outcome_reports_report_known
  CHECK (report IN ('tried', 'helped', 'did_not_help', 'not_a_fit', 'needs_support'));

CREATE INDEX IF NOT EXISTS idx_cor_child_reported_at ON caregiver_outcome_reports (child_id, reported_at);
