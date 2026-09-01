-- 054_behavior_query_indexes.sql
-- Composite indexes for child-scoped list paths used by behavior.ts.
-- Public schema only (not a reserved-schema grant).

CREATE INDEX IF NOT EXISTS idx_tablet_events_child_occurred_id
  ON tablet_events (child_id, occurred_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_care_plan_items_child_review_id
  ON care_plan_items (child_id, review_date, id);

DO $$
BEGIN
  IF to_regclass('public.skill_targets') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS idx_skill_targets_child_id
      ON public.skill_targets (child_id, id);
  ELSIF to_regclass('assessment.skill_targets') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS idx_skill_targets_child_id
      ON assessment.skill_targets (child_id, id);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_ic_child_completed_at
  ON intervention_completions (child_id, completed_at DESC);

-- Idempotency key for recordInterventionCompletion (also in 014; re-stated so
-- drizzle-kit-pushed databases that skipped 014 still get ON CONFLICT support).
CREATE UNIQUE INDEX IF NOT EXISTS idx_ic_child_intervention_completed_at
  ON intervention_completions (child_id, intervention_id, completed_at);
