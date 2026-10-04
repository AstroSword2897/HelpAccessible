-- Epic 3: Retention policy object — clinical/legal-gated purge authorization.
-- retain_days NULL = pending clinical review (not "keep forever").

ALTER TABLE data_retention_policies
  ALTER COLUMN retain_days DROP NOT NULL;

ALTER TABLE data_retention_policies
  DROP CONSTRAINT IF EXISTS data_retention_policies_retain_days_check;

ALTER TABLE data_retention_policies
  ADD CONSTRAINT data_retention_policies_retain_days_check
  CHECK (retain_days IS NULL OR retain_days > 0);

ALTER TABLE data_retention_policies
  ADD COLUMN IF NOT EXISTS policy_kind TEXT NOT NULL DEFAULT 'pending_review',
  ADD COLUMN IF NOT EXISTS policy_spec JSONB,
  ADD COLUMN IF NOT EXISTS purge_authorized BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS reviewed_by TEXT,
  ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS review_ref TEXT;

ALTER TABLE data_retention_policies
  DROP CONSTRAINT IF EXISTS data_retention_policies_policy_kind_check;

ALTER TABLE data_retention_policies
  ADD CONSTRAINT data_retention_policies_policy_kind_check
  CHECK (
    policy_kind IN (
      'pending_review',
      'fixed_duration',
      'age_based',
      'legal_hold',
      'clinical_hold',
      'purge_blocked'
    )
  );

ALTER TABLE data_retention_policies
  DROP CONSTRAINT IF EXISTS data_retention_policies_authorized_requires_review;

ALTER TABLE data_retention_policies
  ADD CONSTRAINT data_retention_policies_authorized_requires_review
  CHECK (
    purge_authorized = FALSE
    OR (
      policy_kind NOT IN ('pending_review', 'purge_blocked', 'legal_hold', 'clinical_hold')
      AND reviewed_by IS NOT NULL
      AND reviewed_at IS NOT NULL
      AND (
        (policy_kind = 'fixed_duration' AND retain_days IS NOT NULL)
        OR (policy_kind = 'age_based' AND policy_spec IS NOT NULL)
      )
    )
  );

-- Backfill existing seeded rows.
UPDATE data_retention_policies
SET policy_kind = 'fixed_duration'
WHERE retain_days IS NOT NULL
  AND policy_kind = 'pending_review'
  AND domain NOT IN ('crisis_events', 'instructional_review_queue');

UPDATE data_retention_policies
SET policy_kind = 'purge_blocked'
WHERE domain IN ('crisis_events', 'instructional_review_queue')
  -- Re-runnable: never overwrite a retention decision made after this migration first ran.
  AND policy_kind NOT IN ('legal_hold', 'clinical_hold');

-- Behavior domains — pending review (no engineering default retain_days).
INSERT INTO data_retention_policies (domain, privacy_class, retain_days, policy_kind, description)
VALUES
  ('behavior_events', 'behavioral', NULL, 'pending_review', 'ABC/FBA events — pending clinical/legal review'),
  ('care_plan_items', 'behavioral', NULL, 'pending_review', 'Care plan items — pending clinical/legal review'),
  ('outcome_snapshots', 'behavioral', NULL, 'pending_review', 'Outcome snapshots — pending clinical/legal review'),
  ('intervention_completions', 'behavioral', NULL, 'pending_review', 'Intervention completions — pending clinical/legal review'),
  ('care_plan_replace_audit', 'safety_audit', NULL, 'purge_blocked', 'Care plan replace audit — do not purge without legal review')
ON CONFLICT (domain, privacy_class) DO NOTHING;

-- Optional DOB for age-based retention enforcement.
ALTER TABLE child_profiles
  ADD COLUMN IF NOT EXISTS date_of_birth DATE;
