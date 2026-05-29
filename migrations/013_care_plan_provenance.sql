ALTER TABLE care_plan_items
  ADD COLUMN IF NOT EXISTS intervention_id TEXT,
  ADD COLUMN IF NOT EXISTS source_pattern_id TEXT,
  ADD COLUMN IF NOT EXISTS source_rule_id TEXT,
  ADD COLUMN IF NOT EXISTS applied_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'manual';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'care_plan_items_source_check'
  ) THEN
    ALTER TABLE care_plan_items
      ADD CONSTRAINT care_plan_items_source_check
      CHECK (source IN ('manual', 'rule_engine'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_cpi_child_intervention
  ON care_plan_items (child_id, intervention_id)
  WHERE intervention_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_cpi_child_rule
  ON care_plan_items (child_id, source_rule_id)
  WHERE source_rule_id IS NOT NULL;
