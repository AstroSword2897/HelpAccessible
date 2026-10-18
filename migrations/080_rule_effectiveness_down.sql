-- Down migration for 080. Drops the report tables and the stamped versions (the report can be recomputed for
-- weeks still within the job's lookback; older closed weeks are lost).
DROP TABLE IF EXISTS rule_effectiveness_flags;
DROP TABLE IF EXISTS rule_effectiveness_weekly;
ALTER TABLE outcome_snapshots DROP COLUMN IF EXISTS ruleset_version;
ALTER TABLE care_plan_items DROP COLUMN IF EXISTS ruleset_version;
