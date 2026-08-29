-- Play-comm (My World = Playtime) persistence.
-- Additive only: no FKs to behavior_events, adaptive scoring, or pattern tables.
-- Scoring / inference columns must never be added to these tables. The forbidden
-- identifier list lives in shared/learn-and-play/play-comm/bannedFields.ts and is
-- enforced by scripts/ci-no-play-comm-banned-fields.sh; it is deliberately not
-- duplicated here so the two lists cannot drift.

CREATE TABLE IF NOT EXISTS communication_messages (
  id TEXT PRIMARY KEY,
  child_id INTEGER NOT NULL REFERENCES child_profiles(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  segments JSONB NOT NULL,
  child_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  output_mode TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT communication_messages_segments_array_check CHECK (jsonb_typeof(segments) = 'array'),
  CONSTRAINT communication_messages_output_mode_check CHECK (
    output_mode IN ('visual', 'speech_output', 'both', 'none')
  ),
  CONSTRAINT communication_messages_status_check CHECK (status IN ('draft', 'sent'))
);

CREATE INDEX IF NOT EXISTS idx_communication_messages_child_session
  ON communication_messages (child_id, session_id, created_at DESC);

CREATE TABLE IF NOT EXISTS functional_support_plans (
  id TEXT PRIMARY KEY,
  child_id INTEGER NOT NULL REFERENCES child_profiles(id) ON DELETE CASCADE,
  context TEXT NOT NULL,
  label TEXT NOT NULL,
  selected_by TEXT NOT NULL,
  reviewed_by TEXT[] NOT NULL DEFAULT '{}',
  reviewed_at TIMESTAMPTZ NOT NULL,
  next_review_at TIMESTAMPTZ NOT NULL,
  approved_responses JSONB NOT NULL,
  prevention_supports JSONB NOT NULL DEFAULT '[]'::jsonb,
  partner_notes TEXT,
  safety_notes TEXT,
  established BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT functional_support_plans_context_check CHECK (
    context IN (
      'transition',
      'work_demand',
      'waiting',
      'sensory_environment',
      'peer_interaction',
      'hygiene',
      'meal',
      'community',
      'custom'
    )
  ),
  CONSTRAINT functional_support_plans_selected_by_check CHECK (
    selected_by IN ('child', 'caregiver', 'teacher', 'partner')
  ),
  CONSTRAINT functional_support_plans_responses_array_check CHECK (jsonb_typeof(approved_responses) = 'array')
);

CREATE INDEX IF NOT EXISTS idx_functional_support_plans_child_context
  ON functional_support_plans (child_id, context);

-- Append-only. Ownership FK to child_profiles only — never to scoring tables.
CREATE TABLE IF NOT EXISTS functional_support_events (
  id SERIAL PRIMARY KEY,
  child_id INTEGER NOT NULL REFERENCES child_profiles(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL,
  context_id TEXT,
  response_id TEXT NOT NULL,
  modality TEXT NOT NULL,
  initiated_by TEXT NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT functional_support_events_initiated_by_check CHECK (
    initiated_by IN ('child', 'partner_assisted')
  )
);

CREATE INDEX IF NOT EXISTS idx_functional_support_events_child_occurred
  ON functional_support_events (child_id, occurred_at DESC);

-- FK to functional_support_events only (not scoring).
CREATE TABLE IF NOT EXISTS partner_response_events (
  id SERIAL PRIMARY KEY,
  functional_support_event_id INTEGER NOT NULL REFERENCES functional_support_events(id) ON DELETE CASCADE,
  action_id TEXT NOT NULL,
  recorded_by TEXT NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT partner_response_events_recorded_by_check CHECK (
    recorded_by IN ('caregiver', 'teacher', 'clinician')
  )
);

CREATE INDEX IF NOT EXISTS idx_partner_response_events_support_event
  ON partner_response_events (functional_support_event_id, occurred_at DESC);

CREATE TABLE IF NOT EXISTS repair_events (
  id SERIAL PRIMARY KEY,
  action_id TEXT NOT NULL,
  child_id INTEGER NOT NULL REFERENCES child_profiles(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL,
  prior_message_id TEXT,
  new_segment_id TEXT,
  occurred_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_repair_events_child_occurred
  ON repair_events (child_id, occurred_at DESC);

INSERT INTO data_retention_policies (domain, privacy_class, retain_days, description)
VALUES
  ('communication_messages', 'behavioral', 365, 'Play-comm drafts and sent multimodal messages'),
  ('functional_support_plans', 'behavioral', 730, 'Team-approved functional support plans'),
  ('functional_support_events', 'behavioral', 365, 'Append-only functional support requests (not ABC scoring)'),
  ('partner_response_events', 'behavioral', 365, 'Partner actions following functional support'),
  ('repair_events', 'behavioral', 365, 'Communication repair ribbon usage')
ON CONFLICT (domain, privacy_class) DO NOTHING;
