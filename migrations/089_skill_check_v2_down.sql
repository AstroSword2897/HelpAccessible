-- Rollback 089: un-retire v1, remove unreferenced v2 rows, keep referenced v2 rows retired, drop age_months.

UPDATE assessment.item_bank
SET status = 'provisional', retired_at = NULL
WHERE version = 1
  AND model = 'rasch_pcm'
  AND item_code ~ '^(communication|social|adaptive|play|physical|advanced)\.[0-9]{2}$'
  AND status = 'retired';

-- Answers given to v2 questions keep their row (the 064 trigger refuses to remove a referenced row).
DELETE FROM assessment.item_bank b
WHERE b.version = 2
  AND b.item_key ~ '_v2$'
  AND NOT EXISTS (SELECT 1 FROM assessment.assessment_responses r WHERE r.item_bank_id = b.id);

UPDATE assessment.item_bank
SET status = 'retired', retired_at = COALESCE(retired_at, NOW())
WHERE version = 2 AND item_key ~ '_v2$';

ALTER TABLE assessment.skill_assessments DROP COLUMN IF EXISTS age_months;
