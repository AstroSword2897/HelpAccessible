-- Epic D1: Common filter indexes + retention policy config (additive).

CREATE INDEX IF NOT EXISTS idx_voice_usage_events_child_created
  ON voice_usage_events (child_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_voice_usage_events_type_created
  ON voice_usage_events (event_type, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_tablet_events_child_type_occurred
  ON tablet_events (child_id, event_type, occurred_at DESC);

CREATE INDEX IF NOT EXISTS idx_voice_system_events_type_created
  ON voice_system_events (event_type, created_at DESC);

-- Retention defaults by privacy_class / domain (D2). Worker dry-runs against this table.
CREATE TABLE IF NOT EXISTS data_retention_policies (
  id SERIAL PRIMARY KEY,
  domain TEXT NOT NULL,
  privacy_class TEXT NOT NULL,
  retain_days INTEGER NOT NULL,
  description TEXT,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT data_retention_policies_retain_days_check CHECK (retain_days > 0),
  CONSTRAINT data_retention_policies_domain_privacy_unique UNIQUE (domain, privacy_class)
);

INSERT INTO data_retention_policies (domain, privacy_class, retain_days, description)
VALUES
  ('voice_usage_events', 'behavioral', 90, 'Consent-gated behavioral voice telemetry'),
  ('voice_system_events', 'system', 180, 'System voice health events (no child id)'),
  ('tablet_events', 'behavioral', 365, 'Structured tablet interaction events'),
  ('session_logs', 'behavioral', 365, 'Caregiver-visible session history'),
  ('adaptive_events', 'behavioral', 365, 'Narrow adaptive event log (hot)'),
  ('crisis_events', 'safety_audit', 730, 'Crisis lifecycle audit — do not purge without legal review')
ON CONFLICT (domain, privacy_class) DO NOTHING;
