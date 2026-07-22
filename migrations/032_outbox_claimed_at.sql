-- Durable soft-claim for claimUnpublishedOutboxEvents (FOR UPDATE alone does not span callers).
ALTER TABLE outbox_events
  ADD COLUMN IF NOT EXISTS claimed_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_outbox_events_claimed_at
  ON outbox_events (claimed_at)
  WHERE published_at IS NULL;
