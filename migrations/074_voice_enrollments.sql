-- VERIFY-2: voice enrollment ids become server-only.
-- The id is the key to a child's voice model in the voice service. It moves out of the
-- client-editable child_profiles.communication_board JSON into this table, which no API route
-- returns or accepts. Owner-approved data change (docs/backlog/VERIFY-2-enrollment-id-validation.md):
--   1. copy each existing VALID id (64 lowercase hex) into voice_enrollments;
--   2. remove voice.enrollmentId from every stored board (invalid ids are discarded with it).
-- Idempotent: safe to re-run.

CREATE TABLE IF NOT EXISTS voice_enrollments (
  child_id integer PRIMARY KEY REFERENCES child_profiles(id) ON DELETE CASCADE,
  enrollment_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE voice_enrollments DROP CONSTRAINT IF EXISTS voice_enrollments_enrollment_id_format;
ALTER TABLE voice_enrollments
  ADD CONSTRAINT voice_enrollments_enrollment_id_format CHECK (enrollment_id ~ '^[0-9a-f]{64}$');

INSERT INTO voice_enrollments (child_id, enrollment_id)
SELECT id, communication_board -> 'voice' ->> 'enrollmentId'
FROM child_profiles
WHERE (communication_board -> 'voice' ->> 'enrollmentId') ~ '^[0-9a-f]{64}$'
ON CONFLICT (child_id) DO NOTHING;

UPDATE child_profiles
SET communication_board = communication_board #- '{voice,enrollmentId}'
WHERE communication_board -> 'voice' ? 'enrollmentId';
