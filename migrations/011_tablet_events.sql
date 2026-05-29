CREATE TABLE IF NOT EXISTS tablet_events (
  id SERIAL PRIMARY KEY,
  child_id INTEGER NOT NULL REFERENCES child_profiles(id) ON DELETE CASCADE,
  client_event_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  payload JSONB NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS tablet_events_client_event_id_unique
  ON tablet_events(client_event_id);

CREATE INDEX IF NOT EXISTS idx_tablet_events_child_id
  ON tablet_events(child_id);

CREATE INDEX IF NOT EXISTS idx_tablet_events_occurred_at
  ON tablet_events(occurred_at);

