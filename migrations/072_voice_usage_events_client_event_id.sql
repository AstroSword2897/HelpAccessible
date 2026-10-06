-- AUX-60: voice telemetry that a device can deliver late and re-send safely.
-- A browser speech fallback is reported exactly when the server is unreachable, so the tablet
-- queues the event and sends it later. Two columns make that correct:
--   client_event_id  device-generated id; unique per child, so a re-send is ignored. The
--                    uniqueness is a Postgres index, so it holds across any number of server
--                    replicas (cloud deployment), not per process.
--   occurred_at      when the event happened on the device. created_at stays the receive time,
--                    so a delayed delivery is not counted at the wrong time.
-- Both NULL for rows written before this migration and for events sent without them.
-- Re-runnable: CI applies every migration twice.

ALTER TABLE voice_usage_events ADD COLUMN IF NOT EXISTS client_event_id TEXT;
ALTER TABLE voice_usage_events ADD COLUMN IF NOT EXISTS occurred_at TIMESTAMPTZ;

ALTER TABLE voice_usage_events DROP CONSTRAINT IF EXISTS voice_usage_events_client_event_id_check;
ALTER TABLE voice_usage_events
  ADD CONSTRAINT voice_usage_events_client_event_id_check
  CHECK (client_event_id IS NULL OR char_length(client_event_id) <= 64);

CREATE UNIQUE INDEX IF NOT EXISTS voice_usage_events_child_client_event_unique
  ON voice_usage_events (child_id, client_event_id)
  WHERE client_event_id IS NOT NULL;

COMMENT ON COLUMN voice_usage_events.client_event_id IS
  'Device-generated id; a re-sent event with the same (child_id, client_event_id) is ignored.';
COMMENT ON COLUMN voice_usage_events.occurred_at IS
  'When the event happened on the device; created_at is when the server received it.';
