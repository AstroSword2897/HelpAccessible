CREATE TABLE IF NOT EXISTS crisis_events (
  id              SERIAL PRIMARY KEY,
  child_id        INTEGER NOT NULL REFERENCES child_profiles(id) ON DELETE CASCADE,
  trigger_type    TEXT NOT NULL
    CHECK (trigger_type IN ('pattern_threshold', 'caregiver_sos', 'recommendation_neglect')),
  severity        TEXT NOT NULL DEFAULT 'warning'
    CHECK (severity IN ('warning', 'urgent', 'critical')),
  status          TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'acknowledged', 'escalated', 'resolved')),
  trigger_payload JSONB NOT NULL DEFAULT '{}',
  fired_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  acknowledged_at TIMESTAMPTZ,
  acknowledged_by INTEGER REFERENCES users(id),
  escalated_at    TIMESTAMPTZ,
  escalated_by    INTEGER REFERENCES users(id),
  resolved_at     TIMESTAMPTZ,
  resolved_by     INTEGER REFERENCES users(id),
  resolution_note TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_ce_one_open_per_trigger
  ON crisis_events (child_id, trigger_type)
  WHERE status IN ('open', 'acknowledged');

CREATE INDEX IF NOT EXISTS idx_ce_child_status ON crisis_events (child_id, status);
CREATE INDEX IF NOT EXISTS idx_ce_fired_at ON crisis_events (fired_at DESC);
CREATE INDEX IF NOT EXISTS idx_ce_status_open ON crisis_events (status)
  WHERE status IN ('open', 'acknowledged');

CREATE TABLE IF NOT EXISTS crisis_alert_deliveries (
  id              SERIAL PRIMARY KEY,
  crisis_event_id INTEGER NOT NULL REFERENCES crisis_events(id) ON DELETE CASCADE,
  recipient_id    INTEGER NOT NULL REFERENCES users(id),
  channel         TEXT NOT NULL CHECK (channel IN ('in_app', 'email')),
  status          TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'delivered', 'failed')),
  delivered_at    TIMESTAMPTZ,
  failure_reason  TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cad_recipient ON crisis_alert_deliveries (recipient_id, status);
CREATE INDEX IF NOT EXISTS idx_cad_crisis ON crisis_alert_deliveries (crisis_event_id);
