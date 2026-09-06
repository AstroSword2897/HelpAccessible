-- Rollback 064 assessment item versioning / responses / shadow_scores.

DROP TRIGGER IF EXISTS trg_item_bank_protect ON assessment.item_bank;
DROP FUNCTION IF EXISTS assessment.item_bank_protect_fn();

DROP TABLE IF EXISTS assessment.shadow_scores;
DROP TABLE IF EXISTS assessment.assessment_responses;

DROP INDEX IF EXISTS assessment.uq_item_bank_code_version;

DO $$
BEGIN
  IF to_regclass('assessment.item_bank') IS NOT NULL THEN
    DELETE FROM assessment.item_bank
    WHERE model = 'rasch_pcm' AND status = 'provisional' AND calibration_ref = 'uninformative-prior';
  END IF;
END $$;

ALTER TABLE assessment.item_bank DROP CONSTRAINT IF EXISTS item_bank_rasch_pcm_params_check;
ALTER TABLE assessment.item_bank DROP CONSTRAINT IF EXISTS item_bank_status_check;
ALTER TABLE assessment.item_bank
  ADD CONSTRAINT item_bank_status_check
  CHECK (status IN ('draft', 'calibrated', 'retired'));

ALTER TABLE assessment.item_bank
  DROP COLUMN IF EXISTS retired_at,
  DROP COLUMN IF EXISTS active_from,
  DROP COLUMN IF EXISTS step_thresholds,
  DROP COLUMN IF EXISTS model,
  DROP COLUMN IF EXISTS content_version,
  DROP COLUMN IF EXISTS subdomain,
  DROP COLUMN IF EXISTS version,
  DROP COLUMN IF EXISTS item_code;
