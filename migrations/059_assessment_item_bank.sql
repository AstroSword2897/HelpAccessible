-- ADR 009: 3PL item bank in assessment schema.
CREATE TABLE IF NOT EXISTS assessment.item_bank (
  id SERIAL PRIMARY KEY,
  item_key TEXT NOT NULL UNIQUE,
  item_text TEXT NOT NULL,
  domain TEXT NOT NULL,
  discrimination_a NUMERIC(6, 4) NOT NULL CHECK (discrimination_a > 0),
  difficulty_b NUMERIC(6, 4) NOT NULL,
  guessing_c NUMERIC(5, 4) NOT NULL CHECK (guessing_c >= 0 AND guessing_c < 1),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'calibrated', 'retired')),
  calibration_ref TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_item_bank_domain ON assessment.item_bank(domain);
CREATE INDEX IF NOT EXISTS idx_item_bank_status ON assessment.item_bank(status);

-- Dev/staging seed (idempotent)
INSERT INTO assessment.item_bank (
  item_key, item_text, domain, discrimination_a, difficulty_b, guessing_c, status, calibration_ref
) VALUES
  (
    'comm_request_help_v1',
    'Can the child request help using AAC or speech?',
    'communication',
    1.2000, 0.0000, 0.2000, 'calibrated', 'seed-v1'
  ),
  (
    'social_joint_attention_v1',
    'Does the child share attention toward an object or event with a partner?',
    'social',
    1.0500, -0.5000, 0.1800, 'calibrated', 'seed-v1'
  )
ON CONFLICT (item_key) DO NOTHING;

ALTER TABLE assessment.item_bank OWNER TO auxel_assessment;
