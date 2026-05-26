-- Global non-identity voice system telemetry.
CREATE TABLE IF NOT EXISTS voice_system_events (
  id SERIAL PRIMARY KEY,
  privacy_class TEXT NOT NULL DEFAULT 'system',
  component TEXT NOT NULL,
  event_type TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT 'unknown',
  latency_ms INTEGER,
  status_code INTEGER,
  failure_code TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT voice_system_events_privacy_class_check CHECK (privacy_class = 'system'),
  CONSTRAINT voice_system_events_failure_code_check CHECK (failure_code IS NULL OR char_length(failure_code) <= 64),
  CONSTRAINT voice_system_events_latency_check CHECK (latency_ms IS NULL OR latency_ms >= 0),
  CONSTRAINT voice_system_events_status_code_check CHECK (status_code IS NULL OR (status_code >= 100 AND status_code <= 599))
);

CREATE INDEX IF NOT EXISTS idx_voice_system_events_created_at ON voice_system_events(created_at);
CREATE INDEX IF NOT EXISTS idx_voice_system_events_event_type ON voice_system_events(event_type);
CREATE INDEX IF NOT EXISTS idx_voice_system_events_component ON voice_system_events(component);

COMMENT ON TABLE voice_system_events IS 'Global non-identity voice telemetry for provider health and latency.';
COMMENT ON COLUMN voice_system_events.component IS 'Originating component: client, routes, node_proxy, voice_service.';
