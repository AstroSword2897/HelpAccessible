-- Reviewed evidence relationships add context and traceability around BLM recommendations.
-- They annotate existing deterministic results and are never read by the BLM decision pipeline.

CREATE TABLE IF NOT EXISTS rag_evidence_claims (
  id                     SERIAL PRIMARY KEY,
  chunk_id               INTEGER NOT NULL REFERENCES rag_chunks(id) ON DELETE CASCADE,
  relationship           TEXT NOT NULL,
  intervention_id        TEXT NOT NULL,
  pattern_id             TEXT NOT NULL DEFAULT '*',
  claim_text             TEXT NOT NULL,
  age_groups             JSONB NOT NULL DEFAULT '[]'::jsonb,
  communication_methods  JSONB NOT NULL DEFAULT '[]'::jsonb,
  limitations            TEXT,
  safety_considerations  JSONB NOT NULL DEFAULT '[]'::jsonb,
  contextual_information TEXT,
  proposed_by            TEXT NOT NULL,
  status                 TEXT NOT NULL DEFAULT 'proposed',
  reviewed_by            TEXT,
  reviewer_role          TEXT,
  reviewed_on            DATE,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT rag_evidence_claims_relationship
    CHECK (relationship IN ('supports', 'limits', 'contextualizes', 'contradicts')),
  CONSTRAINT rag_evidence_claims_status
    CHECK (status IN ('proposed', 'approved', 'rejected')),
  CONSTRAINT rag_evidence_claims_reviewed
    CHECK (status = 'proposed' OR (reviewed_by IS NOT NULL AND reviewer_role IS NOT NULL AND reviewed_on IS NOT NULL)),
  -- Owner review of #278: the proposer can't approve their own claim.
  CONSTRAINT rag_evidence_claims_not_self_approved
    CHECK (status = 'proposed' OR lower(trim(reviewed_by)) <> lower(trim(proposed_by))),
  CONSTRAINT rag_evidence_claims_reviewer_role
    CHECK (reviewer_role IS NULL OR reviewer_role IN ('behavior_clinical', 'slp_aac', 'multidisciplinary')),
  CONSTRAINT rag_evidence_claims_claim_text CHECK (length(trim(claim_text)) > 0),
  CONSTRAINT rag_evidence_claims_age_groups_array CHECK (jsonb_typeof(age_groups) = 'array'),
  CONSTRAINT rag_evidence_claims_communication_methods_array
    CHECK (jsonb_typeof(communication_methods) = 'array'),
  CONSTRAINT rag_evidence_claims_safety_considerations_array
    CHECK (jsonb_typeof(safety_considerations) = 'array')
);

CREATE UNIQUE INDEX IF NOT EXISTS rag_evidence_claims_unique
  ON rag_evidence_claims (chunk_id, relationship, intervention_id, pattern_id);
CREATE INDEX IF NOT EXISTS rag_evidence_claims_lookup
  ON rag_evidence_claims (intervention_id, pattern_id, relationship)
  WHERE status = 'approved';
