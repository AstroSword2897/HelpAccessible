-- Feedback consolidation package 5 (F-08): the therapist review channel. A linked therapist records a finding; the
-- caregiver records a decision. A review never changes care_plan_items or the child's settings, and no BLM, crisis or
-- rule-effectiveness code reads this table. The therapist's note is the only free text (at most 1000 characters).
CREATE TABLE IF NOT EXISTS therapist_reviews (
  id SERIAL PRIMARY KEY,
  child_id INTEGER NOT NULL REFERENCES child_profiles(id) ON DELETE CASCADE,
  opened_by TEXT NOT NULL,
  status TEXT NOT NULL,
  intervention_id TEXT,
  care_plan_item_id INTEGER REFERENCES care_plan_items(id) ON DELETE SET NULL,
  therapist_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  finding TEXT,
  note TEXT,
  reviewed_at TIMESTAMPTZ,
  decision TEXT,
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Separate statements so the checks also land on a table db:push created first; drop first to stay re-runnable.
ALTER TABLE therapist_reviews DROP CONSTRAINT IF EXISTS therapist_reviews_values_known;
ALTER TABLE therapist_reviews ADD CONSTRAINT therapist_reviews_values_known CHECK (
  opened_by IN ('caregiver', 'therapist')
  AND status IN ('requested', 'reviewed')
  AND (finding IS NULL OR finding IN ('no_concern', 'concern', 'suggested_change'))
  AND (decision IS NULL OR decision IN ('agree', 'not_now', 'discuss'))
  AND (note IS NULL OR char_length(note) <= 1000)
);

-- A request has no finding or decision; a review has a finding and its time; only a review can be decided.
ALTER TABLE therapist_reviews DROP CONSTRAINT IF EXISTS therapist_reviews_lifecycle;
ALTER TABLE therapist_reviews ADD CONSTRAINT therapist_reviews_lifecycle CHECK (
  (status = 'requested' AND finding IS NULL AND reviewed_at IS NULL AND decision IS NULL AND decided_at IS NULL)
  OR (status = 'reviewed' AND finding IS NOT NULL AND reviewed_at IS NOT NULL
      AND (decision IS NULL) = (decided_at IS NULL))
);

CREATE INDEX IF NOT EXISTS idx_tr_child_created_at ON therapist_reviews (child_id, created_at);

-- At most one open request per child and topic, so two quick "Ask your therapist" taps can't make two.
CREATE UNIQUE INDEX IF NOT EXISTS idx_tr_one_open_request
  ON therapist_reviews (child_id, COALESCE(intervention_id, ''), COALESCE(care_plan_item_id, 0))
  WHERE status = 'requested';
