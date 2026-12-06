ALTER TABLE outcome_snapshots DROP CONSTRAINT IF EXISTS outcome_snapshots_lineage_object;
ALTER TABLE outcome_snapshots DROP COLUMN IF EXISTS recommendation_lineage;
