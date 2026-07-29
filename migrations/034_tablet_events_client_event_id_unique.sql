-- Ensure tablet_events.client_event_id is uniquely indexed (idempotent ingest).
-- Historical installs may have a non-unique index with the same name if created via
-- a drifted Drizzle schema; dedupe then recreate as UNIQUE.

DELETE FROM tablet_events a
USING tablet_events b
WHERE a.client_event_id = b.client_event_id
  AND a.id > b.id;

DROP INDEX IF EXISTS tablet_events_client_event_id_unique;

CREATE UNIQUE INDEX IF NOT EXISTS tablet_events_client_event_id_unique
  ON tablet_events(client_event_id);
