-- Plan 2.2 (docs/behavior/RULE_EFFECTIVENESS.md): read-only rule-effectiveness report.
-- The rule-set version that produced an applied item or snapshot is stamped at apply time from here on; rows
-- from before stay NULL and are reported as "unrecorded" (no back-fill).
ALTER TABLE care_plan_items ADD COLUMN IF NOT EXISTS ruleset_version TEXT;
ALTER TABLE outcome_snapshots ADD COLUMN IF NOT EXISTS ruleset_version TEXT;

-- One row per rule key and closed cohort week. Counts only: no child or household ids. Written once when the
-- week closes and never updated; a correction is a new row with revision + 1 and a reason.
CREATE TABLE IF NOT EXISTS rule_effectiveness_weekly (
  id               SERIAL PRIMARY KEY,
  ruleset_version  TEXT NOT NULL,
  rule_id          TEXT NOT NULL,
  applied_week     DATE NOT NULL,
  recommended      INTEGER NOT NULL,
  applied          INTEGER NOT NULL,
  practising       INTEGER NOT NULL,
  past_review      INTEGER NOT NULL,
  stalled          INTEGER NOT NULL,
  mature           INTEGER NOT NULL,
  improving        INTEGER NOT NULL,
  adverse          INTEGER NOT NULL,
  neutral          INTEGER NOT NULL,
  households       INTEGER NOT NULL,
  revision         INTEGER NOT NULL DEFAULT 1,
  revision_reason  TEXT,
  computed_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT rule_effectiveness_weekly_revision_reason CHECK (revision = 1 OR revision_reason IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS rule_effectiveness_weekly_key
  ON rule_effectiveness_weekly (ruleset_version, rule_id, applied_week, revision);

-- Clinician review flags (2.2b, 2.2c). metrics_json holds the trailing-window aggregates, no ids.
CREATE TABLE IF NOT EXISTS rule_effectiveness_flags (
  id               SERIAL PRIMARY KEY,
  ruleset_version  TEXT NOT NULL,
  rule_id          TEXT NOT NULL,
  trigger          TEXT NOT NULL,
  window_end       DATE NOT NULL,
  metrics_json     JSONB NOT NULL,
  status           TEXT NOT NULL DEFAULT 'open',
  reviewed_by      TEXT,
  decision         TEXT,
  decided_at       TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT rule_effectiveness_flags_trigger CHECK (trigger IN ('stall_rate', 'adverse_rate', 'apply_rate')),
  CONSTRAINT rule_effectiveness_flags_status CHECK (status IN ('open', 'reviewed')),
  CONSTRAINT rule_effectiveness_flags_decision CHECK (decision IS NULL OR decision IN ('keep', 'adjust', 'retire'))
);
CREATE UNIQUE INDEX IF NOT EXISTS rule_effectiveness_flags_key
  ON rule_effectiveness_flags (ruleset_version, rule_id, trigger, window_end);
