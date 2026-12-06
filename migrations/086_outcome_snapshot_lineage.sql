-- ADR-019 / feedback consolidation package 2: keep each recommendation state apart on the apply snapshot.
-- recommendation_ids stays "generated". Crisis neglect reads recommendation_lineage->'inPlan' only; rule
-- effectiveness reads recommendation_lineage->'displayed'. Rows written before this migration hold the empty default,
-- so they are never treated as seen or adopted.
ALTER TABLE outcome_snapshots
  ADD COLUMN IF NOT EXISTS recommendation_lineage JSONB NOT NULL
  DEFAULT '{"displayed": [], "selected": [], "gateAllowed": [], "gateRefused": [], "applied": [], "inPlan": []}'::jsonb;

-- Drop first so the file stays re-runnable (CI applies every migration twice).
ALTER TABLE outcome_snapshots DROP CONSTRAINT IF EXISTS outcome_snapshots_lineage_object;
ALTER TABLE outcome_snapshots
  ADD CONSTRAINT outcome_snapshots_lineage_object CHECK (jsonb_typeof(recommendation_lineage) = 'object');
