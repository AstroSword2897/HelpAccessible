CREATE TABLE IF NOT EXISTS outbox_events (
  id              SERIAL PRIMARY KEY,
  event_id        UUID NOT NULL,
  aggregate_type  TEXT NOT NULL,
  aggregate_id    TEXT NOT NULL,
  event_type      TEXT NOT NULL,
  payload         JSONB NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  published_at    TIMESTAMPTZ,
  claimed_at      TIMESTAMPTZ,
  attempt_count   INTEGER NOT NULL DEFAULT 0,
  last_error      TEXT,
  CONSTRAINT outbox_events_event_id_unique UNIQUE (event_id)
);

CREATE INDEX IF NOT EXISTS idx_outbox_events_unpublished
  ON outbox_events (id)
  WHERE published_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_outbox_events_aggregate
  ON outbox_events (aggregate_type, aggregate_id);

CREATE INDEX IF NOT EXISTS idx_outbox_events_claimed_at
  ON outbox_events (claimed_at)
  WHERE published_at IS NULL;
