-- Privacy-safe child-scoped voice usage telemetry.
CREATE TABLE IF NOT EXISTS voice_usage_events (
  id SERIAL PRIMARY KEY,
  child_id INTEGER NOT NULL,
  privacy_class TEXT NOT NULL DEFAULT 'behavioral',
  event_type TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT 'unknown',
  ui_action_id TEXT,
  latency_ms INTEGER,
  failure_code TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT voice_usage_events_privacy_class_check CHECK (privacy_class = 'behavioral'),
  CONSTRAINT voice_usage_events_ui_action_id_check CHECK (ui_action_id IS NULL OR char_length(ui_action_id) <= 64),
  CONSTRAINT voice_usage_events_failure_code_check CHECK (failure_code IS NULL OR char_length(failure_code) <= 64),
  CONSTRAINT voice_usage_events_latency_check CHECK (latency_ms IS NULL OR latency_ms >= 0)
);

CREATE INDEX IF NOT EXISTS idx_voice_usage_events_child_id ON voice_usage_events(child_id);
CREATE INDEX IF NOT EXISTS idx_voice_usage_events_created_at ON voice_usage_events(created_at);
CREATE INDEX IF NOT EXISTS idx_voice_usage_events_event_type ON voice_usage_events(event_type);

COMMENT ON TABLE voice_usage_events IS 'Child-scoped privacy-safe voice usage telemetry; no raw text or audio.';
COMMENT ON COLUMN voice_usage_events.child_id IS 'Child profile id for behavioral voice telemetry.';
COMMENT ON COLUMN voice_usage_events.ui_action_id IS 'Neutral non-semantic UI action id, e.g. aacSpeakButton.';
