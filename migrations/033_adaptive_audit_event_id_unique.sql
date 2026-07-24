-- Idempotent adaptive event ingest: one logical eventId → at most one audit row.
CREATE UNIQUE INDEX IF NOT EXISTS adaptive_audit_events_event_id_unique
  ON adaptive_audit_events (event_id);
